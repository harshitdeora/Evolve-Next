"""FastAPI backend — the complete EVOLVE API.

Typed schemas, meaningful errors, SSE event streaming, durable run control.
The frontend never talks to worker processes directly; everything goes through
this API + SQLite so that refreshing/closing the browser never affects a run.
"""
from __future__ import annotations

import asyncio
import json
import time
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse, StreamingResponse
from pydantic import BaseModel

from . import db, integrations, orchestrator, repo_analysis
from .config import PROJECT_ROOT
from .schemas import (
    CreateRunRequest,
    RepoAnalyzeRequest,
    RunControlRequest,
    RunConfig,
)
from .reporting import collect_run_metrics

app = FastAPI(title="EVOLVE API", version="1.0.0",
              description="Autonomous Software Evolution Engine")
app.add_middleware(
    CORSMiddleware, allow_origins=["http://localhost:3002", "http://127.0.0.1:3002"],
    allow_methods=["GET", "POST"], allow_headers=["Content-Type"],
)

_start_time = time.time()
_watchdog_started = False


@app.on_event("startup")
def startup() -> None:
    global _watchdog_started
    db.init_db()
    if not _watchdog_started:
        orchestrator.start_watchdog()
        _watchdog_started = True


# ---------------------------------------------------------------- health

@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "version": "1.0.0",
            "uptime_s": round(time.time() - _start_time, 1),
            "db": str(db.DB_PATH)}


# ---------------------------------------------------------------- repo

@app.post("/api/repo/analyze")
def analyze_repo(req: RepoAnalyzeRequest) -> dict:
    return repo_analysis.analyze(req.url)


# ---------------------------------------------------------------- runs

@app.post("/api/runs")
def create_run(req: CreateRunRequest) -> dict:
    analysis = repo_analysis.analyze(req.repo_url)
    if not analysis.get("ok"):
        raise HTTPException(status_code=400, detail=analysis.get("error"))
    if analysis.get("source") != "demo":
        raise HTTPException(status_code=501, detail={
            "code": "isolation_unavailable",
            "message": "Repository execution is unavailable until isolated workers are configured. Repository analysis remains available."})
    if analysis["access"] == "private-unsupported":
        raise HTTPException(status_code=403, detail={
            "code": "private_repo",
            "message": "This repository is private and no GITHUB_TOKEN with "
                       "access is configured. Public repos and demo: keys are supported."})
    branch = req.branch or analysis["default_branch"] or "main"
    config = req.config.model_dump()
    run_id = db.new_id("run")
    try:
        ws = repo_analysis.prepare_workspace(req.repo_url, branch, run_id)
    except Exception as e:
        raise HTTPException(status_code=502, detail={
            "code": "snapshot_failed",
            "message": f"Could not create an isolated snapshot: {e}"})
    db.create_run({
        "id": run_id, "repo_url": req.repo_url,
        "repo_name": analysis["name"], "repo_source": analysis["source"],
        "branch": branch, "commit_sha": ws["commit_sha"],
        "config_json": db.j(config), "status": "created",
        "phase": "initialized", "workers": config.get("workers", 3),
        "created_at": db.utcnow(),
    })
    db.emit_event(run_id, "System", "run_created", {
        "message": f"run created for {analysis['name']}@{branch}",
        "snapshot_fingerprint": ws["fingerprint"]})
    return {"run_id": run_id, "summary": {
        "repo": analysis["name"], "branch": branch,
        "commit_sha": ws["commit_sha"],
        "preset": config.get("preset"),
        "duration_minutes": config.get("duration_minutes"),
        "workspace": "isolated snapshot created" if ws else None,
    }}


@app.get("/api/runs")
def list_runs() -> list[dict]:
    out = []
    for r in db.list_runs():
        counters = db.uj(r["counters_json"], {}) or {}
        out.append({
            "run_id": r["id"], "repo_name": r["repo_name"], "repo_url": r["repo_url"],
            "branch": r["branch"], "status": r["status"], "phase": r["phase"],
            "outcome": r["outcome"], "generation": r["generation"],
            "created_at": r["created_at"], "started_at": r["started_at"],
            "finished_at": r["finished_at"], "preset": (db.uj(r["config_json"], {}) or {}).get("preset"),
            "variants_verified": counters.get("verified_count",
                                              _count_variants(r["id"], "verified")),
            "variants_rejected": counters.get("rejected_count",
                                              _count_variants(r["id"], "rejected")),
        })
    return out


def _count_variants(run_id: str, status: str) -> int:
    with db.conn() as c:
        return c.execute("SELECT COUNT(*) FROM variants WHERE run_id=? AND status=?",
                         (run_id, status)).fetchone()[0]


@app.get("/api/runs/{run_id}")
def get_run(run_id: str) -> dict:
    r = db.get_run(run_id)
    if r is None:
        raise HTTPException(status_code=404, detail="run not found")
    counters = db.uj(r["counters_json"], {}) or {}
    config = db.uj(r["config_json"], {}) or {}
    return {
        "run_id": r["id"], "repo_name": r["repo_name"], "repo_url": r["repo_url"],
        "branch": r["branch"], "commit_sha": r["commit_sha"],
        "status": r["status"], "phase": r["phase"], "outcome": r["outcome"],
        "generation": r["generation"], "config": config,
        "counters": counters, "baseline": db.uj(r["baseline_json"], {}),
        "heartbeat_at": r["heartbeat_at"], "worker_pid": r["worker_pid"],
        "created_at": r["created_at"], "started_at": r["started_at"],
        "finished_at": r["finished_at"], "error": r["error"],
        "has_report": bool(r["report_md"]), "has_pr": bool(db.get_pull_request(run_id)),
    }


@app.post("/api/runs/{run_id}/control")
def control_run(run_id: str, req: RunControlRequest) -> dict:
    if db.get_run(run_id) is None:
        raise HTTPException(status_code=404, detail="run not found")
    action = req.action
    if action == "start":
        try:
            pid = orchestrator.start_run(run_id)
        except Exception as e:
            raise HTTPException(status_code=500, detail=str(e))
        return {"ok": True, "status": "running", "worker_pid": pid}
    if action == "pause":
        ok = orchestrator.pause_run(run_id)
    elif action == "resume":
        ok = orchestrator.resume_run(run_id)
    elif action == "stop":
        ok = orchestrator.stop_run(run_id)
    elif action == "crash_test":
        ok = orchestrator.crash_test(run_id)
        if not ok:
            raise HTTPException(status_code=409, detail={
                "code": "not_running",
                "message": "crash test requires a running worker process"})
        return {"ok": True, "status": "recovering", "detail":
                "SIGKILL delivered; the watchdog will respawn the worker from the "
                "last durable checkpoint within seconds."}
    else:
        raise HTTPException(status_code=400, detail="unknown action")
    if not ok:
        raise HTTPException(status_code=409, detail={
            "code": "invalid_state", "message": f"cannot {action} run in current state"})
    return {"ok": True, "status": db.get_run(run_id)["status"]}


# ---------------------------------------------------------------- events (SSE)

@app.get("/api/runs/{run_id}/events")
async def stream_events(run_id: str, after: int = 0, format: str = "sse"):
    if db.get_run(run_id) is None:
        raise HTTPException(status_code=404, detail="run not found")
    if format == "json":
        events = db.events_after(run_id, after, limit=200)
        lines = [json.dumps({"id": e["id"], "ts": e["ts"], "agent": e["agent"],
                             "type": e["etype"], "payload": db.uj(e["payload_json"], {})},
                            default=str) for e in events]
        return PlainTextResponse("\n".join(lines), media_type="application/x-ndjson")

    async def gen():
        last = after
        idle = 0.0
        while True:
            events = db.events_after(run_id, last, limit=200)
            if events:
                for e in events:
                    last = e["id"]
                    payload = json.dumps({
                        "id": e["id"], "ts": e["ts"], "agent": e["agent"],
                        "type": e["etype"], "payload": db.uj(e["payload_json"], {}),
                    }, default=str)
                    if format == "json":
                        yield f"{payload}\n"
                    else:
                        yield f"id: {e['id']}\ndata: {payload}\n\n"
                idle = 0.0
                await asyncio.sleep(0.25)
            else:
                run = db.get_run(run_id)
                done = run and run["status"] in ("completed", "failed", "stopped")
                if done and idle > 3.0:
                    yield "event: end\ndata: {}\n\n"
                    return
                idle += 0.5
                if format != "json" and int(idle * 2) % 30 == 0:
                    yield ": keepalive\n\n"
                await asyncio.sleep(0.5)

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache",
                                      "X-Accel-Buffering": "no"})


# ---------------------------------------------------------------- data views

@app.get("/api/runs/{run_id}/graph")
def run_graph(run_id: str) -> dict:
    if db.get_run(run_id) is None:
        raise HTTPException(status_code=404, detail="run not found")
    variants = db.variants_for_run(run_id)
    nodes = [{
        "id": "baseline", "generation": 0, "target": "*", "strategy": "original",
        "strategy_kind": "baseline", "status": "baseline", "island": None,
        "is_pareto": False, "selected": False, "time_ms": None, "mem_kb": None,
    }]
    for v in variants:
        nodes.append({
            "id": v["id"], "generation": v["generation"], "target": v["target"],
            "strategy": v["strategy"], "strategy_kind": v["strategy_kind"],
            "status": v["status"], "island": v["island"],
            "is_pareto": bool(v["is_pareto"]), "selected": bool(v["selected"]),
            "time_ms": v["time_ms"], "mem_kb": v["mem_kb"],
            "parents": db.uj(v["parents_json"], []),
            "reject_reason": v["reject_reason"],
        })
    edges = []
    for v in variants:
        parents = db.uj(v["parents_json"], [])
        if parents:
            for p in parents:
                edges.append({"from": p, "to": v["id"], "type": "crossover"})
        elif v["strategy_kind"] == "mutation":
            edges.append({"from": "baseline", "to": v["id"], "type": "mutation"})
    return {"nodes": nodes, "edges": edges}


@app.get("/api/runs/{run_id}/candidates")
def run_candidates(run_id: str, status: Optional[str] = None,
                   target: Optional[str] = None) -> list[dict]:
    variants = db.variants_for_run(run_id)
    out = []
    for v in variants:
        if status and v["status"] != status:
            continue
        if target and v["target"] != target:
            continue
        out.append({
            "id": v["id"], "target": v["target"], "generation": v["generation"],
            "strategy": v["strategy"], "strategy_kind": v["strategy_kind"],
            "island": v["island"], "status": v["status"],
            "reject_reason": v["reject_reason"],
            "parents": db.uj(v["parents_json"], []),
            "time_ms": v["time_ms"], "mem_kb": v["mem_kb"],
            "complexity": v["complexity"], "is_pareto": bool(v["is_pareto"]),
            "selected": bool(v["selected"]),
        })
    return out


@app.get("/api/runs/{run_id}/candidates/{cid}")
def candidate_detail(run_id: str, cid: str) -> dict:
    v = db.get_variant(cid)
    if v is None or v["run_id"] != run_id:
        raise HTTPException(status_code=404, detail="candidate not found")
    verifications = [r for r in db.verification_for_run(run_id)
                     if r["variant_id"] == cid]
    cex = [c for c in db.counterexamples_for_run(run_id) if c["variant_id"] == cid]
    parent_details = []
    for p in db.uj(v["parents_json"], []):
        pv = db.get_variant(p)
        if pv:
            parent_details.append({"id": pv["id"], "strategy": pv["strategy"],
                                   "generation": pv["generation"],
                                   "island": pv["island"], "status": pv["status"]})
    return {
        "id": v["id"], "target": v["target"], "generation": v["generation"],
        "strategy": v["strategy"], "strategy_kind": v["strategy_kind"],
        "island": v["island"], "status": v["status"], "diff": v["diff"],
        "source": v["source"], "reject_reason": v["reject_reason"],
        "decision_note": db.uj(v["decision_note"], {}),
        "time_ms": v["time_ms"], "mem_kb": v["mem_kb"],
        "complexity": v["complexity"], "samples": db.uj(v["samples_json"], {}),
        "quality": db.uj(v["quality_json"], {}),
        "is_pareto": bool(v["is_pareto"]), "selected": bool(v["selected"]),
        "ancestry": db.uj(v["ancestry_json"], []),
        "parents": parent_details,
        "verification": [{
            "kind": x["kind"], "result": x["result"], "detail": x["detail"],
            "counterexample": db.uj(x["counterexample_json"]),
        } for x in verifications],
        "counterexamples": [{
            "input": db.uj(c["input_json"], {}),
            "expected": db.uj(c["expected_json"]),
            "actual": db.uj(c["actual_json"]),
            "property": c["property"], "source": c["source"],
        } for c in cex],
    }


@app.get("/api/runs/{run_id}/pareto")
def run_pareto(run_id: str) -> dict:
    variants = db.variants_for_run(run_id)
    points = [{
        "id": "baseline", "label": "baseline", "target": "*", "generation": 0,
        "time_ms": None, "mem_kb": None, "complexity": 1, "is_baseline": True,
        "dominated": False, "is_pareto": False, "selected": False, "island": None,
    }]
    for v in variants:
        if v["time_ms"] is None:
            continue
        points.append({
            "id": v["id"], "label": f"{v['target']}·{v['strategy'][:22]}",
            "target": v["target"], "generation": v["generation"],
            "time_ms": v["time_ms"], "mem_kb": v["mem_kb"],
            "complexity": v["complexity"] or 1, "is_baseline": False,
            "dominated": v["status"] == "extinct",
            "is_pareto": bool(v["is_pareto"]), "selected": bool(v["selected"]),
            "island": v["island"], "status": v["status"],
        })
    targets = db.targets_for_run(run_id)
    baseline_points = [{
        "id": f"base_{t['name']}", "label": f"baseline·{t['name']}",
        "target": t["name"], "generation": 0,
        "time_ms": t["baseline_time_ms"], "mem_kb": t["baseline_mem_kb"],
        "complexity": t["complexity"] or 1, "is_baseline": True,
        "dominated": False, "is_pareto": False, "selected": False,
        "island": None, "status": "baseline",
    } for t in targets if t["baseline_time_ms"]]
    return {"points": points + baseline_points,
            "objectives": ["time_ms", "mem_kb", "complexity"]}


@app.get("/api/runs/{run_id}/immune")
def run_immune(run_id: str) -> dict:
    cex = db.counterexamples_for_run(run_id)
    verifications = db.verification_for_run(run_id)
    variants = db.variants_for_run(run_id)
    categories: dict[str, int] = {}
    for c in cex:
        prop = c["property"].split(":")[0]
        categories[prop] = categories.get(prop, 0) + 1
    rejected = [{
        "id": v["id"], "target": v["target"], "strategy": v["strategy"],
        "generation": v["generation"], "reject_reason": v["reject_reason"],
        "island": v["island"],
    } for v in variants if v["status"] == "rejected"]
    prior = db.counterexamples_from_prior_runs(
        db.get_run(run_id)["repo_name"], run_id) if db.get_run(run_id) else []
    replays = [r for r in verifications if r["kind"] == "immune_replay"]
    return {
        "tested_variants": len([v for v in variants if v["status"] != "pending"]),
        "rejected_variants": rejected,
        "counterexamples": [{
            "id": c["id"], "variant_id": c["variant_id"], "target": c["target"],
            "input": db.uj(c["input_json"], {}),
            "expected": db.uj(c["expected_json"]),
            "actual": db.uj(c["actual_json"]),
            "property": c["property"], "source": c["source"],
        } for c in cex],
        "categories": categories,
        "regression_failures": [{
            "variant_id": r["variant_id"], "detail": r["detail"],
        } for r in verifications if r["kind"] == "regression" and r["result"] == "fail"],
        "remembered_failures": [{
            "id": c["id"], "target": c["target"], "source": c["source"],
            "property": c["property"],
            "input": db.uj(c["input_json"], {}),
            "from_run": c["run_id"],
        } for c in prior[:20]],
        "replays": [{
            "variant_id": r["variant_id"], "result": r["result"],
            "detail": r["detail"],
        } for r in replays],
    }


@app.get("/api/runs/{run_id}/verification")
def run_verification(run_id: str) -> dict:
    rows = db.verification_for_run(run_id)
    summary: dict[str, int] = {}
    for r in rows:
        summary[f"{r['kind']}:{r['result']}"] = \
            summary.get(f"{r['kind']}:{r['result']}", 0) + 1
    z3_rows = [r for r in rows if r["kind"] in ("z3", "z3_pair")]
    return {
        "results": [{
            "id": r["id"], "variant_id": r["variant_id"], "kind": r["kind"],
            "result": r["result"], "detail": r["detail"],
            "counterexample": db.uj(r["counterexample_json"]),
        } for r in rows],
        "formal": [{
            "variant_id": r["variant_id"], "kind": r["kind"], "result": r["result"],
            "detail": r["detail"],
            "counterexample": db.uj(r["counterexample_json"]),
        } for r in z3_rows],
        "summary": summary,
        "modeled_domain": {
            "input": "bounded integers in [-10^6, 10^6], divisor/modulus > 0",
            "constructs": "arithmetic, comparisons, min/max, ternaries, if/else with returns",
            "not_supported": "loops, function calls, non-integer types (reported as unsupported)",
        },
    }


@app.get("/api/runs/{run_id}/universes")
def run_universes(run_id: str) -> list[dict]:
    rows = db.universes_for_run(run_id)
    variants = db.variants_for_run(run_id)
    out = []
    for u in rows:
        island_variants = [v for v in variants if v["island"] == u["key"]]
        verified = [v for v in island_variants if v["status"] == "verified"]
        best = min(verified, key=lambda v: v["time_ms"] or 1e18) if verified else None
        out.append({
            "key": u["key"], "focus": u["focus"], "generation": u["generation"],
            "population_size": len(island_variants),
            "verified": len(verified),
            "best": {"id": best["id"], "strategy": best["strategy"],
                     "time_ms": best["time_ms"], "mem_kb": best["mem_kb"]} if best else None,
            "migrants_in": u["migrants_in"], "crossovers": u["crossovers"],
            "status": u["status"],
        })
    return out


@app.get("/api/runs/{run_id}/strategies")
def run_strategies(run_id: str) -> list[dict]:
    run = db.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="run not found")
    stats = db.strategy_stats(run["repo_name"])
    out = []
    for k, s in stats.items():
        plays = max(s["plays"], 1)
        out.append({
            "strategy": k, "plays": s["plays"], "wins": s["wins"],
            "losses": s["losses"], "reward_sum": s["reward_sum"],
            "avg_reward": round(s["reward_sum"] / plays, 4),
            "last_run_id": s["last_run_id"],
        })
    out.sort(key=lambda x: -x["reward_sum"])
    return out


@app.get("/api/runs/{run_id}/workloads")
def run_workloads(run_id: str) -> dict:
    rows = db.workload_results_for_run(run_id)
    grouped: dict[str, list[dict]] = {}
    for r in rows:
        grouped.setdefault(f"{r['target']}::{r['variant_id']}", []).append({
            "factor": r["size"], "base_ms": r["base_time_ms"],
            "cand_ms": r["cand_time_ms"], "base_mem_kb": r["base_mem_kb"],
            "cand_mem_kb": r["cand_mem_kb"], "scenario": r["scenario"],
        })
    return {
        "experiments": [{
            "target": k.split("::")[0], "variant_id": k.split("::")[1],
            "sizes": sorted(v, key=lambda x: x["factor"]),
        } for k, v in grouped.items()],
        "note": "Controlled experiments on representative workloads — not "
                "production forecasts.",
    }


# ---------------------------------------------------------------- memory

@app.get("/api/memory")
def memory_view(repo: Optional[str] = None) -> dict:
    runs = db.list_runs()
    if repo:
        runs = [r for r in runs if r["repo_name"] == repo]
    repo_key = repo or (runs[0]["repo_name"] if runs else "")
    strategies = db.strategy_stats(repo_key)
    with db.conn() as c:
        cex_rows = c.execute(
            """SELECT ce.*, r.repo_name FROM counterexamples ce
               JOIN runs r ON r.id = ce.run_id ORDER BY ce.id DESC LIMIT 50"""
        ).fetchall()
    runs_info = [{
        "run_id": r["id"], "repo": r["repo_name"], "status": r["status"],
        "outcome": r["outcome"], "generation": r["generation"],
        "created_at": r["created_at"], "finished_at": r["finished_at"],
        "verified": _count_variants(r["id"], "verified"),
        "rejected": _count_variants(r["id"], "rejected"),
    } for r in runs]
    timeline = [{
        "run_id": r["id"], "created_at": r["created_at"],
        "outcome": r["outcome"], "repo": r["repo_name"],
        "memory_used": bool(db.events_after(r["id"], 0, limit=3000)),
    } for r in runs]
    return {
        "repo_key": repo_key,
        "runs": runs_info,
        "strategy_memory": [{
            "strategy": k, "plays": s["plays"], "wins": s["wins"],
            "losses": s["losses"], "reward_sum": s["reward_sum"],
        } for k, s in strategies.items()],
        "immune_memory": [{
            "id": c["id"], "target": c["target"], "source": c["source"],
            "property": c["property"], "repo": c["repo_name"],
            "input": db.uj(c["input_json"], {}),
        } for c in cex_rows],
        "timeline": timeline,
    }


# ---------------------------------------------------------------- report / PR

@app.get("/api/runs/{run_id}/report")
def run_report(run_id: str) -> dict:
    r = db.get_run(run_id)
    if r is None:
        raise HTTPException(status_code=404, detail="run not found")
    if not r["report_md"]:
        metrics = collect_run_metrics(run_id)
        return {"status": "pending" if r["status"] in ("running", "paused", "created")
                else "available",
                "outcome": r["outcome"], "markdown": None,
                "preview_metrics": metrics["counts"]}
    return {"status": "available", "outcome": r["outcome"],
            "markdown": r["report_md"], "metrics": db.uj(r["report_json"], {})}


@app.get("/api/runs/{run_id}/report/export")
def report_export(run_id: str, format: str = "md") -> PlainTextResponse:
    r = db.get_run(run_id)
    if r is None:
        raise HTTPException(status_code=404, detail="run not found")
    if format == "json":
        payload = db.uj(r["report_json"], {}) or {"run_id": run_id}
        return PlainTextResponse(json.dumps(payload, indent=2, default=str),
                                 media_type="application/json")
    if not r["report_md"]:
        raise HTTPException(status_code=409, detail="report not generated yet")
    return PlainTextResponse(r["report_md"], media_type="text/markdown")


@app.get("/api/runs/{run_id}/pr-proposal")
def pr_proposal(run_id: str) -> dict:
    pr = db.get_pull_request(run_id)
    if pr is None:
        raise HTTPException(status_code=404, detail="no PR proposal for this run")
    proposal = db.uj(pr["proposal_json"], {})
    import os
    token = bool(os.environ.get("GITHUB_TOKEN") or os.environ.get("EVOLVE_GITHUB_TOKEN"))
    return {
        "run_id": run_id, "repo": proposal.get("repo"),
        "base_branch": proposal.get("base_branch"),
        "proposal_branch": proposal.get("proposal_branch"),
        "files_changed": proposal.get("files_changed", []),
        "title": proposal.get("title"), "body": proposal.get("body"),
        "patch_available": bool(pr["patch_path"]),
        "pr_created": bool(pr["pr_url"]), "pr_url": pr["pr_url"],
        "token_available": token,
    }


@app.get("/api/runs/{run_id}/patch")
def run_patch(run_id: str) -> PlainTextResponse:
    pr = db.get_pull_request(run_id)
    if pr is None or not pr["patch_path"] or not Path(pr["patch_path"]).exists():
        raise HTTPException(status_code=404, detail="patch not available")
    return PlainTextResponse(Path(pr["patch_path"]).read_text(encoding="utf-8"),
                             media_type="text/x-diff")


class PrCreateRequest(BaseModel):
    confirm: bool = True


@app.post("/api/runs/{run_id}/pr-create")
def pr_create(run_id: str, req: PrCreateRequest) -> dict:
    pr = db.get_pull_request(run_id)
    if pr is None:
        raise HTTPException(status_code=404, detail="no PR proposal for this run")
    if pr["pr_url"]:
        return {"ok": True, "pr_url": pr["pr_url"], "detail": "draft PR already exists "
                "— duplicate creation is prevented during recovery"}
    import os
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("EVOLVE_GITHUB_TOKEN")
    if not token:
        raise HTTPException(status_code=409, detail={
            "code": "no_token",
            "message": "GITHUB_TOKEN is not configured in this environment, so an "
                       "authorized draft PR cannot be created. Use the patch export "
                       "(downloadable) or configure a token with repo scope."})
    proposal = db.uj(pr["proposal_json"], {})
    run = db.get_run(run_id)
    parts = run["repo_name"].split("/")
    if len(parts) != 2 or run["repo_source"] != "github":
        raise HTTPException(status_code=409, detail={
            "code": "not_a_github_repo",
            "message": "Draft PRs apply to connected GitHub repositories only; "
                       "demo repositories provide patch export instead."})
    owner, repo = parts
    import urllib.request
    import urllib.error
    body = json.dumps({
        "title": proposal.get("title"),
        "body": proposal.get("body"),
        "head": proposal.get("proposal_branch"),
        "base": proposal.get("base_branch"),
        "draft": True,
    }).encode()
    req = urllib.request.Request(
        f"https://api.github.com/repos/{owner}/{repo}/pulls",
        data=body, method="POST",
        headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
                 "User-Agent": "EVOLVE/1.0", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode())
            db.set_pr_url(run_id, data.get("html_url"))
            return {"ok": True, "pr_url": data.get("html_url")}
    except urllib.error.HTTPError as e:
        detail = e.read().decode()[:300]
        raise HTTPException(status_code=502, detail={
            "code": "github_error", "message": f"GitHub API returned {e.code}: {detail}"})


# ---------------------------------------------------------------- settings

@app.get("/api/settings/integrations")
def settings_integrations() -> list[dict]:
    return integrations.all_statuses()


@app.get("/api/demo-info")
def demo_info() -> dict:
    return {"demo_url": "demo:dataforge",
            "description": "Bundled authorised demo repository with real bottlenecks"}


def main() -> None:  # pragma: no cover
    import argparse
    import uvicorn

    parser = argparse.ArgumentParser(description="EVOLVE API server")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--host", default="127.0.0.1")
    args = parser.parse_args()
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
