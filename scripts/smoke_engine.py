"""End-to-end engine smoke test: create run → discovery → baseline → 2 generations."""
import json
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
_scratch = tempfile.TemporaryDirectory(prefix="evolve-smoke-")
os.environ["EVOLVE_DATA_DIR"] = _scratch.name

from backend.evolve import db, repo_analysis
from backend.evolve.config import WORKSPACES_DIR
from backend.evolve.worker import Worker

db.init_db()

# fresh test run (small budget)
RUN_ID = "run_smoke01"
# clean previous
import sqlite3
with db.conn() as c:
    for table in ["events", "targets", "variants", "verification", "counterexamples",
                  "universes", "strategies", "workload_results", "checkpoints",
                  "pull_requests", "runs"]:
        c.execute(f"DELETE FROM {table}")
shutil.rmtree(WORKSPACES_DIR / RUN_ID, ignore_errors=True)

config = {
    "preset": "quick", "duration_minutes": 1, "population_size": 6, "workers": 3,
    "max_generations": 2, "max_candidates": 40, "cpu_budget_minutes": 10,
    "mem_budget_mb": 2048, "ai_budget_tokens": 0, "experiment_timeout_s": 60,
    "targets": "auto",
    "objectives": {"time": 1.0, "memory": 1.0, "reliability": 0.6,
                   "maintainability": 0.5, "scalability": 0.5},
    "require_formal_verification": False, "reuse_memory": False, "draft_pr": True,
}
db.create_run({
    "id": RUN_ID, "repo_url": "demo:dataforge", "repo_name": "dataforge",
    "repo_source": "demo", "branch": "main", "commit_sha": None,
    "config_json": db.j(config), "status": "created", "phase": "initialized",
    "workers": 3, "created_at": db.utcnow(),
})
ws = repo_analysis.prepare_workspace("demo:dataforge", "main", RUN_ID)
print("workspace:", ws["workspace"], "fingerprint:", ws["fingerprint"])

t0 = time.time()
Worker(RUN_ID).run()
print(f"\nworker finished in {time.time()-t0:.1f}s")

run = db.get_run(RUN_ID)
print("status:", run["status"], "| phase:", run["phase"], "| outcome:", run["outcome"])
print("counters:", run["counters_json"])

variants = db.variants_for_run(RUN_ID)
if run["status"] != "completed" or not any(v["status"] == "verified" for v in variants):
    raise SystemExit("Smoke run did not complete with any verified candidates")
print(f"\nvariants: {len(variants)}")
for v in variants:
    print(f"  g{v['generation']} [{v['island']:<14}] {v['target']:<22} {v['strategy']:<42} "
          f"{v['status']:<9} t={v['time_ms']} mem={v['mem_kb']} par={db.uj(v['parents_json'], [])}")

cex = db.counterexamples_for_run(RUN_ID)
print(f"\ncounterexamples: {len(cex)}")
for c in cex[:6]:
    print("  ", c["target"], c["source"], str(db.uj(c["input_json"], {}))[:90])

ver = db.verification_for_run(RUN_ID)
z3 = [v for v in ver if v["kind"] in ("z3", "z3_pair")]
print(f"\nz3 results: {[(v['result'], v['detail'][:40]) for v in z3]}")

report = run["report_md"]
print("\nreport head:", (report or "(none)")[:300])
pr = db.get_pull_request(RUN_ID)
print("\nPR proposal:", bool(pr), "| patch path:", pr["patch_path"] if pr else None)
if pr:
    print("patch first lines:", Path(pr["patch_path"]).read_text()[:400])
