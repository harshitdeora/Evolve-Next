"""Orchestrator — supervises durable worker processes.

Runs inside the FastAPI process. Responsibilities:
- spawn/kill worker subprocesses (`python3 -m backend.evolve.worker`),
- watchdog: detect dead/stale workers and respawn them from durable
  checkpoints (crash recovery — restart-safe, idempotent),
- pause / resume / stop / crash-test controls,
- the browser never influences run lifecycle; the API only talks to this
  supervisor and to SQLite.
"""
from __future__ import annotations

import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

from . import db
from .config import WORKSPACES_DIR

PROJECT_ROOT = Path(__file__).resolve().parents[2]
STALE_HEARTBEAT_S = 45
WATCHDOG_INTERVAL_S = 8

_lock = threading.Lock()
_procs: dict[str, subprocess.Popen] = {}
_restarts: dict[str, list[float]] = {}


def _python() -> str:
    return sys.executable


def spawn_worker(run_id: str) -> int:
    if not isinstance(run_id, str) or not re.fullmatch(r"run_[0-9a-f]{12}", run_id):
        raise ValueError("Invalid run ID")
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Node.js is required for the Omega workflow")
    env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "LC_ALL", "SYSTEMROOT", "EVOLVE_DATA_DIR") if k in os.environ}
    env["PYTHONPATH"] = str(PROJECT_ROOT)
    env["EVOLVE_PYTHON"] = _python()
    proc = subprocess.Popen(
        [node, str(PROJECT_ROOT / "scripts" / "omega-worker.mjs"), run_id],
        cwd=str(PROJECT_ROOT), env=env,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    _procs[run_id] = proc
    db.update_run(run_id, worker_pid=proc.pid, heartbeat_at=db.utcnow())
    return proc.pid


def start_run(run_id: str) -> int:
    run = db.get_run(run_id)
    if run is None:
        raise ValueError("run not found")
    if run["status"] == "running":
        return run["worker_pid"] or 0
    with _lock:
        _restarts.pop(run_id, None)
        db.update_run(run_id, status="running", error=None)
        db.emit_event(run_id, "System", "run_started",
                      {"message": "evolution run started (durable worker spawned)"})
        try:
            return spawn_worker(run_id)
        except Exception as exc:
            db.update_run(run_id, status="failed", error="Could not start Omega worker")
            db.emit_event(run_id, "System", "worker_start_failed", {"error": type(exc).__name__})
            raise


def stop_run(run_id: str, graceful: bool = True) -> bool:
    run = db.get_run(run_id)
    if run is None:
        return False
    db.update_run(run_id, status="stopping")
    pid = run["worker_pid"]
    proc = _procs.get(run_id)
    if proc is None or proc.poll() is not None:
        if pid:
            try:
                os.kill(pid, signal.SIGTERM)
            except (ProcessLookupError, PermissionError):
                pass
    # The worker observes "stopping" between stages and can save its evidence.
    # give the worker a moment to finalise; the status flag makes it stop
    # between phases and finalise its evidence
    for _ in range(30):
        run = db.get_run(run_id)
        if run and run["status"] in ("completed", "failed", "stopped"):
            break
        time.sleep(0.3)
    run = db.get_run(run_id)
    if run and run["status"] in ("running", "stopping"):
        if proc and proc.poll() is None and os.name == "posix":
            os.killpg(proc.pid, signal.SIGKILL)
        elif pid:
            try:
                os.kill(pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                pass
        db.update_run(run_id, status="stopped", finished_at=db.utcnow(),
                      worker_pid=None)
        db.emit_event(run_id, "System", "run_stopped",
                      {"message": "run stopped by operator; partial evidence retained"})
    _procs.pop(run_id, None)
    return True


def crash_test(run_id: str) -> bool:
    """SIGKILL the worker to demonstrate real process-termination recovery."""
    run = db.get_run(run_id)
    if run is None or run["status"] != "running":
        return False
    pid = run["worker_pid"]
    killed = False
    proc = _procs.get(run_id)
    if proc and proc.poll() is None and os.name == "posix":
        os.killpg(proc.pid, signal.SIGKILL)
        killed = True
    elif pid:
        try:
            os.kill(pid, signal.SIGKILL)
            killed = True
        except (ProcessLookupError, PermissionError):
            killed = False
    db.emit_event(run_id, "System", "crash_simulated", {
        "message": f"worker process {pid} received SIGKILL — watchdog will recover "
                   f"from the last durable checkpoint",
        "pid": pid,
    })
    return killed


def pause_run(run_id: str) -> bool:
    run = db.get_run(run_id)
    if run is None or run["status"] != "running":
        return False
    db.update_run(run_id, status="paused")
    db.emit_event(run_id, "System", "run_paused", {})
    return True


def resume_run(run_id: str) -> bool:
    run = db.get_run(run_id)
    if run is None:
        return False
    if run["status"] == "paused":
        db.update_run(run_id, status="running")
        db.emit_event(run_id, "System", "run_resumed", {})
        return True
    if run["status"] in ("stopped", "completed") :
        return False
    if run["status"] in ("created", "failed", "recovering"):
        return start_run(run_id) > 0
    return False


def _worker_alive(run_id: str, pid: int | None) -> bool:
    """Liveness check. When we own the Popen (same process), poll() reaps
    zombies so a SIGKILLed worker is correctly reported dead. For PIDs from
    previous orchestrator processes, fall back to signal probing (which can
    see zombies as alive — that is why heartbeats are the secondary signal)."""
    proc = _procs.get(run_id)
    if proc is not None:
        return proc.poll() is None
    if pid is None:
        return False
    try:
        os.kill(pid, 0)
        return True
    except (ProcessLookupError, PermissionError):
        return False


def watchdog_loop(stop_flag: threading.Event) -> None:
    """Recover runs whose worker died unexpectedly (genuine crash recovery)."""
    while not stop_flag.is_set():
        try:
            for run in db.list_runs():
                if run["status"] != "running":
                    continue
                pid = run["worker_pid"]
                stale = False
                if run["heartbeat_at"]:
                    age = _age_seconds(run["heartbeat_at"])
                    stale = age > STALE_HEARTBEAT_S
                dead = not _worker_alive(run["id"], pid)
                if dead or stale:
                    now = time.monotonic()
                    recent = [t for t in _restarts.get(run["id"], []) if now - t < 60]
                    if len(recent) >= 3:
                        old = _procs.pop(run["id"], None)
                        if old and old.poll() is None:
                            if os.name == "posix":
                                os.killpg(old.pid, signal.SIGKILL)
                            else:
                                old.kill()
                        db.update_run(run["id"], status="failed", error="Worker failed repeatedly; inspect the service setup")
                        db.emit_event(run["id"], "System", "recovery_exhausted", {"attempts": len(recent)})
                        continue
                    _restarts[run["id"]] = [*recent, now]
                    old = _procs.pop(run["id"], None)
                    if old and old.poll() is None:
                        if os.name == "posix":
                            os.killpg(old.pid, signal.SIGKILL)
                        else:
                            old.kill()
                        old.wait(timeout=5)
                    db.update_run(run_id := run["id"], status="recovering")
                    db.emit_event(run["id"], "System", "worker_recovering", {
                        "message": f"worker pid {pid} "
                                   f"{'terminated unexpectedly' if dead else 'heartbeat stale'} "
                                   f"— recovering from durable checkpoint",
                        "pid": pid})
                    try:
                        spawn_worker(run["id"])
                    except Exception as exc:
                        db.update_run(run["id"], status="failed", worker_pid=None,
                                      error="Could not restart Omega worker")
                        db.emit_event(run["id"], "System", "worker_start_failed",
                                      {"error": type(exc).__name__})
        except Exception:
            pass
        stop_flag.wait(WATCHDOG_INTERVAL_S)


def _age_seconds(iso_ts: str) -> float:
    from datetime import datetime, timezone
    try:
        return (datetime.now(timezone.utc)
                - datetime.fromisoformat(iso_ts)).total_seconds()
    except Exception:
        return 1e9


def start_watchdog() -> threading.Event:
    stop_flag = threading.Event()
    t = threading.Thread(target=watchdog_loop, args=(stop_flag,), daemon=True)
    t.start()
    return stop_flag


def cleanup_workspace(run_id: str) -> None:
    shutil.rmtree(WORKSPACES_DIR / run_id, ignore_errors=True)
