"""Untrusted-code execution sandbox.

Every candidate (and the original baseline) is executed in a *fresh subprocess*
with hard resource limits:

- CPU seconds (RLIMIT_CPU) and wall-clock timeout,
- address-space memory cap (RLIMIT_AS),
- process-count cap (RLIMIT_NPROC),
- minimal environment (no secrets, no tokens),
- working directory pinned to the run workspace,
- no access to EVOLVE credentials; no network calls are required by the harness.

The harness protocol: the sandbox writes `harness.py` next to the module under
test; the parent process invokes `python3 -c` with JSON in / JSON out via stdin
and stdout, and enforces the timeout. In production Docker deployment
(see deploy/) these subprocesses are additionally containerised; this module is
the in-host isolation layer and documents its own limits honestly.
"""
from __future__ import annotations

import json
import os
import resource
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable

from .config import (
    SANDBOX_CPU_SECONDS,
    SANDBOX_MEM_MB,
    SUBPROCESS_TIMEOUT_S,
)

HARNESS_SRC = '''
import json, sys, time, tracemalloc, gc

def _load_module(path, module_name):
    import importlib.util
    spec = importlib.util.spec_from_file_location(module_name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

def _main():
    spec = json.loads(sys.stdin.readline())
    module_path = spec["module_path"]
    module_name = spec["module_name"]
    fn_name = spec["fn_name"]
    calls = spec["calls"]          # list of {"args": [...], "kwargs": {}}
    reps = int(spec.get("reps", 7))
    warmup = int(spec.get("warmup", 2))
    measure = spec.get("measure", "bench")   # bench | check
    mod = _load_module(module_path, module_name)
    fn = getattr(mod, fn_name)

    out = {"ok": True, "results": [], "error": None}

    if measure == "check":
        for c in calls:
            try:
                r = fn(*c["args"], **c.get("kwargs", {}))
                out["results"].append({"args": c["args"], "kwargs": c.get("kwargs", {}),
                                       "result": _ser(r)})
            except Exception as e:
                out["results"].append({"args": c["args"], "kwargs": c.get("kwargs", {}),
                                       "error": f"{type(e).__name__}: {e}"})
        sys.stdout.write(json.dumps(out, default=str))
        return

    # benchmark protocol: identical workloads, warmups, repeated samples
    timings = []
    mem_peak_kb = 0.0
    last_result = None
    for i in range(warmup + reps):
        gc.collect()
        tracemalloc.start()
        t0 = time.perf_counter()
        try:
            for c in calls:
                last_result = fn(*c["args"], **c.get("kwargs", {}))
        except Exception as e:
            out["ok"] = False
            out["error"] = f"{type(e).__name__}: {e}"
            sys.stdout.write(json.dumps(out, default=str))
            return
        dt = time.perf_counter() - t0
        _cur, peak = tracemalloc.get_traced_memory()
        tracemalloc.stop()
        mem_peak_kb = max(mem_peak_kb, peak / 1024.0)
        if i >= warmup:
            timings.append(dt * 1000.0)
    timings.sort()
    n = len(timings)
    median = timings[n // 2] if n % 2 else (timings[n//2 - 1] + timings[n//2]) / 2.0
    out["results"] = [{
        "median_ms": median,
        "samples_ms": timings,
        "min_ms": timings[0],
        "max_ms": timings[-1],
        "stdev_ms": _stdev(timings),
        "peak_mem_kb": mem_peak_kb,
        "reps": n,
        "warmup": warmup,
    }]
    sys.stdout.write(json.dumps(out, default=str))

def _stdev(xs):
    if len(xs) < 2:
        return 0.0
    m = sum(xs) / len(xs)
    return (sum((x - m) ** 2 for x in xs) / (len(xs) - 1)) ** 0.5

def _ser(o):
    try:
        json.dumps(o)
        return o
    except Exception:
        return str(o)

_main()
'''


def _limits() -> Callable[[], None]:
    def apply() -> None:
        cpu = SANDBOX_CPU_SECONDS
        mem = SANDBOX_MEM_MB * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_CPU, (cpu, cpu))
        resource.setrlimit(resource.RLIMIT_AS, (mem, mem))
        resource.setrlimit(resource.RLIMIT_NPROC, (64, 64))
        resource.setrlimit(resource.RLIMIT_FSIZE, (16 * 1024 * 1024, 16 * 1024 * 1024))
    return apply


def run_sandboxed(spec: dict[str, Any], workspace: Path,
                  timeout_s: int = SUBPROCESS_TIMEOUT_S,
                  harness_src: str = HARNESS_SRC) -> dict[str, Any]:
    """Execute a harness spec in a fresh resource-limited subprocess.

    `harness_src` selects the protocol: the default bench/check harness or the
    verification harness (check / differential / property modes)."""
    env = {
        "PATH": "/usr/bin:/bin:/usr/local/bin",
        "HOME": str(workspace),
        "PYTHONHASHSEED": "0",
        "PYTHONDONTWRITEBYTECODE": "1",
        "LC_ALL": "C.UTF-8",
    }
    try:
        proc = subprocess.run(
            [sys.executable, "-I", "-c", harness_src],
            input=json.dumps(spec) + "\n",
            capture_output=True,
            text=True,
            timeout=timeout_s,
            cwd=str(workspace),
            env=env,
            preexec_fn=_limits(),
        )
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": "timeout", "detail": f"harness exceeded {timeout_s}s"}
    if proc.returncode != 0:
        err = (proc.stderr or "").strip().splitlines()
        return {"ok": False, "error": "crash",
                "detail": err[-1] if err else f"exit code {proc.returncode}"}
    try:
        first_line = proc.stdout.strip().splitlines()[-1] if proc.stdout.strip() else "{}"
        return json.loads(first_line)
    except Exception as e:
        return {"ok": False, "error": "harness_output", "detail": str(e)[:200]}


def write_harness(workspace: Path) -> None:
    """Materialise the harness script inside the workspace for auditability."""
    d = workspace / ".evolve"
    d.mkdir(parents=True, exist_ok=True)
    (d / "harness.py").write_text(HARNESS_SRC, encoding="utf-8")


def temp_variant_file(workspace: Path, target: str, cid: str, source: str) -> Path:
    """Write a candidate implementation to an isolated scratch file."""
    safe = "".join(ch if ch.isalnum() else "_" for ch in target)
    d = workspace / ".evolve" / "variants"
    d.mkdir(parents=True, exist_ok=True)
    p = d / f"{safe}__{cid}.py"
    p.write_text(source, encoding="utf-8")
    return p
