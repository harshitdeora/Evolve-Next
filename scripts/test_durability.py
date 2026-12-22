"""Orchestrator durability test: start → pause → resume → SIGKILL → recovery → complete."""
import sys
import os
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
_scratch = tempfile.TemporaryDirectory(prefix="evolve-durability-")
os.environ["EVOLVE_DATA_DIR"] = _scratch.name

from backend.evolve import db, orchestrator, repo_analysis
from backend.evolve.config import WORKSPACES_DIR
import shutil

db.init_db()
RUN_ID = "run_000000000001"
with db.conn() as c:
    for t in ["events", "targets", "variants", "verification", "counterexamples",
              "universes", "strategies", "workload_results", "checkpoints",
              "pull_requests", "runs"]:
        c.execute(f"DELETE FROM {t}")
shutil.rmtree(WORKSPACES_DIR / RUN_ID, ignore_errors=True)

config = {"preset": "quick", "duration_minutes": 2, "population_size": 8,
          "workers": 3, "max_generations": 14, "max_candidates": 120,
          "targets": "auto", "objectives": {"time": 1.0, "memory": 1.0},
          "reuse_memory": False, "draft_pr": True}
db.create_run({"id": RUN_ID, "repo_url": "demo:dataforge", "repo_name": "dataforge",
               "repo_source": "demo", "branch": "main", "commit_sha": None,
               "config_json": db.j(config), "status": "created", "phase": "initialized",
               "workers": 3, "created_at": db.utcnow()})
repo_analysis.prepare_workspace("demo:dataforge", "main", RUN_ID)
orchestrator.start_watchdog()  # normally started by the API process

pid = orchestrator.start_run(RUN_ID)
print(f"worker spawned pid={pid}")
time.sleep(8)
print("status after 8s:", db.get_run(RUN_ID)["status"], "| gen:", db.get_run(RUN_ID)["generation"])

assert orchestrator.pause_run(RUN_ID), "pause failed"
time.sleep(3)
print("paused:", db.get_run(RUN_ID)["status"])
g_at_pause = db.get_run(RUN_ID)["generation"]
assert orchestrator.resume_run(RUN_ID), "resume failed"
print("resumed:", db.get_run(RUN_ID)["status"])
time.sleep(8)
g_after_resume = db.get_run(RUN_ID)["generation"]
print(f"generation {g_at_pause} -> {g_after_resume} after resume")

killed = orchestrator.crash_test(RUN_ID)
print(f"crash_test SIGKILL delivered: {killed}")
time.sleep(2)
print("status 2s after kill:", db.get_run(RUN_ID)["status"])
deadline = time.time() + 180
while time.time() < deadline:
    run = db.get_run(RUN_ID)
    if run["status"] in ("completed", "failed"):
        break
    time.sleep(2)
run = db.get_run(RUN_ID)
print(f"final: status={run['status']} outcome={run['outcome']} gen={run['generation']}")

events = db.events_after(RUN_ID, 0, limit=500)
kinds = [e["etype"] for e in events]
for want in ["crash_simulated", "worker_recovering", "recovery", "run_completed"]:
    present = want in kinds
    print(f"  event '{want}': {'PRESENT' if present else 'MISSING'}")
variants = db.variants_for_run(RUN_ID)
print(f"variants: {len(variants)}, verified: {sum(1 for v in variants if v['status']=='verified')}, "
      f"rejected: {sum(1 for v in variants if v['status']=='rejected')}")
print("report present:", bool(run["report_md"]))
print("PASS" if run["status"] == "completed" else "FAIL")
