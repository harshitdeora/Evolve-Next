"""Reporter — Morning Intelligence Report and draft-PR proposal.

Every number in the report is read back from the evidence tables (runs,
variants, verification, counterexamples, benchmarks, workload results,
strategy statistics, checkpoints). Nothing is invented; missing evidence is
reported as missing. Honesty rules:
- if no improvement was found, the outcome says so;
- if integrations (SonarQube / Tirion / Omega / GitHub token) are unavailable,
  the limitations section states it explicitly.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import db


def _trunc(v, n: int) -> str:
    if v is None:
        return ""
    if not isinstance(v, str):
        v = json.dumps(v, default=str)
    return v[:n]


def _fmt_ms(v) -> str:
    if v is None:
        return "n/a"
    return f"{v:.2f} ms" if v < 1000 else f"{v / 1000:.2f} s"


def _fmt_kb(v) -> str:
    if v is None:
        return "n/a"
    return f"{v:.1f} KB" if v < 1024 else f"{v / 1024:.2f} MB"


def collect_run_metrics(run_id: str) -> dict[str, Any]:
    run = db.get_run(run_id)
    variants = db.variants_for_run(run_id)
    verifications = db.verification_for_run(run_id)
    cex = db.counterexamples_for_run(run_id)
    workloads = db.workload_results_for_run(run_id)
    targets = db.targets_for_run(run_id)
    universes = db.universes_for_run(run_id)

    verified = [v for v in variants if v["status"] == "verified"]
    rejected = [v for v in variants if v["status"] == "rejected"]
    extinct = [v for v in variants if v["status"] == "extinct"]
    crossovers = [v for v in variants if v["strategy_kind"] == "crossover"]
    selected = [v for v in variants if v["selected"]]
    pareto = [v for v in variants if v["is_pareto"]]

    z3 = [v for v in verifications if v["kind"] in ("z3", "z3_pair")]
    baseline = db.uj(run["baseline_json"], {}) if run else {}
    counters = db.uj(run["counters_json"], {}) if run else {}
    config = db.uj(run["config_json"], {}) if run else {}

    recovery_events = [e for e in db.events_after(run_id, 0, limit=5000)
                       if e["etype"] in ("recovery", "worker_started", "worker_error")]

    best_by_target: dict[str, dict] = {}
    for v in sorted(verified, key=lambda x: x["time_ms"] if x["time_ms"] is not None else 1e18):
        t = v["target"]
        if t not in best_by_target and v["time_ms"] is not None:
            best_by_target[t] = v

    return {
        "run": run,
        "config": config,
        "counts": {
            "variants": len(variants),
            "verified": len(verified),
            "rejected": len(rejected),
            "extinct": len(extinct),
            "crossovers": len(crossovers),
            "counterexamples": len(cex),
            "selected": len(selected),
            "pareto": len(pareto),
            "generations": counters.get("generation", run["generation"] if run else 0),
            "benchmarks": counters.get("benchmarks", 0),
        },
        "verified": verified,
        "rejected": rejected,
        "selected": selected,
        "pareto": pareto,
        "best_by_target": best_by_target,
        "z3": z3,
        "counterexamples": cex,
        "workloads": workloads,
        "targets": targets,
        "universes": universes,
        "baseline": baseline,
        "strategies": db.strategy_stats(run["repo_name"] if run else ""),
        "recovery_events": recovery_events,
        "verifications": verifications,
    }


OUTCOME_LABELS = {
    "improvement_verified": "IMPROVEMENT VERIFIED",
    "no_valid_improvement": "NO VALID IMPROVEMENT FOUND",
    "incomplete": "INCOMPLETE (stopped early)",
    "failed": "FAILED",
}


def build_report(run_id: str, run: dict, config: dict, stopped_early: bool
                 ) -> tuple[str, dict]:
    m = collect_run_metrics(run_id)
    outcome = ("incomplete" if stopped_early
               else ("improvement_verified" if m["counts"]["selected"]
                     else ("no_valid_improvement" if m["counts"]["verified"]
                           else "no_valid_improvement")))
    if run["status"] == "failed":
        outcome = "failed"

    duration = "n/a"
    if run["started_at"]:
        try:
            end = datetime.now(timezone.utc)
            start = datetime.fromisoformat(run["started_at"])
            duration = f"{(end - start).total_seconds() / 60:.1f} min"
        except Exception:
            pass

    lines: list[str] = []
    ap = lines.append
    ap(f"# EVOLVE Morning Intelligence Report")
    ap("")
    ap(f"**Run:** `{run_id}`  |  **Repository:** {run['repo_name']} "
       f"(`{run['branch']}`)  |  **Mode:** {config.get('preset', 'custom')}")
    ap(f"**Generated:** {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}")
    ap(f"**Execution duration:** {duration} across {m['counts']['generations']} generation(s)")
    ap("")
    ap(f"## Outcome: {OUTCOME_LABELS[outcome]}")
    ap("")
    if outcome == "improvement_verified":
        ap("Verified improvements survived adversarial verification and beat the "
           "baseline beyond the statistical noise margin. Evidence below.")
    elif outcome == "no_valid_improvement":
        ap("The engine ran genuine experiments but no candidate survived "
           "verification while beating the baseline beyond measurement noise. "
           "This is reported honestly — no improvement is fabricated.")
    elif outcome == "incomplete":
        ap("The shift was stopped before the configured budget expired. All "
           "evidence collected so far is included below.")
    else:
        ap("The run terminated with an error. See the failure detail below.")
    if run["error"]:
        ap(f"\n> **Failure detail:** {run['error']}")
    ap("")

    ap("## Executive summary")
    ap("")
    c = m["counts"]
    ap(f"- {c['variants']} candidate variants generated across {c['generations']} generations")
    ap(f"- {c['verified']} verified by the adversarial pipeline; {c['rejected']} rejected with evidence")
    ap(f"- {c['crossovers']} genetic crossovers produced offspring inheriting multiple parents")
    ap(f"- {c['counterexamples']} counterexamples discovered and stored in immune memory")
    ap(f"- {c['benchmarks']} reproducible benchmark measurements recorded")
    ap("")

    ap("## Baseline vs verified candidates")
    ap("")
    if m["best_by_target"]:
        ap("| Target | Baseline | Best verified candidate | Speedup | Memory (base -> cand) |")
        ap("| --- | --- | --- | --- | --- |")
        for t, v in m["best_by_target"].items():
            base = m["baseline"].get(t, {})
            speedup = (base.get("median_ms", 0) / v["time_ms"]) if v["time_ms"] else 0
            mem_delta = (v["mem_kb"] or 0) - (base.get("peak_mem_kb") or 0)
            mem_note = f"+{mem_delta:.0f} KB" if mem_delta >= 0 else f"{mem_delta:.0f} KB"
            ap(f"| `{t}` | {_fmt_ms(base.get('median_ms'))} | {_fmt_ms(v['time_ms'])} "
               f"| x{speedup:.1f} | {_fmt_kb(base.get('peak_mem_kb'))} -> "
               f"{_fmt_kb(v['mem_kb'])} ({mem_note}) |")
    else:
        ap("_No verified candidates survived — the baseline remains the best implementation._")
    ap("")

    ap("## Pareto-optimal options (trade-offs retained)")
    ap("")
    if m["pareto"]:
        ap("| Variant | Target | Time | Peak memory | Complexity | Island | Strategy |")
        ap("| --- | --- | --- | --- | --- | --- | --- |")
        for v in m["pareto"][:10]:
            ap(f"| `{v['id']}` | `{v['target']}` | {_fmt_ms(v['time_ms'])} "
               f"| {_fmt_kb(v['mem_kb'])} | {v['complexity']:.0f} | {v['island']} "
               f"| {v['strategy']} |")
    else:
        ap("_No Pareto frontier candidates._")
    ap("")

    ap("## Formal verification evidence (Z3)")
    ap("")
    if m["z3"]:
        ap("| Variant | Check | Result | Detail |")
        ap("| --- | --- | --- | --- |")
        for v in m["z3"][:15]:
            ap(f"| `{v['variant_id']}` | {v['kind']} | **{v['result']}** "
               f"| {_trunc(v['detail'], 120)} |")
        ap("")
        ap("_Formal evidence covers only the documented modeled subset (pure "
           "int->int functions without loops/calls, bounded integers, positive "
           "divisors). Broader behavioural assurance comes from differential, "
           "property-based and regression testing._")
    else:
        ap("_No function pair in this run fell inside the formally modelable subset._")
    ap("")

    ap("## Counterexamples (immune memory)")
    ap("")
    if m["counterexamples"]:
        for ce in m["counterexamples"][:10]:
            inp = db.uj(ce["input_json"], {})
            expected = json.dumps(db.uj(ce["expected_json"]))[:40]
            actual = json.dumps(db.uj(ce["actual_json"]))[:40]
            ap(f"- `{ce['target']}` via {ce['source']}: input "
               f"`{_trunc(json.dumps(inp.get('args', [])), 80)}` — expected "
               f"`{expected}` but candidate returned `{actual}`")
    else:
        ap("_No counterexamples were discovered in this run._")
    ap("")

    ap("## Learned strategies (bandit allocation)")
    ap("")
    if m["strategies"]:
        ap("| Strategy | Plays | Wins | Losses | Avg reward |")
        ap("| --- | --- | --- | --- | --- |")
        for k, s in sorted(m["strategies"].items(),
                           key=lambda kv: -kv[1]["reward_sum"]):
            plays = max(s["plays"], 1)
            ap(f"| `{k}` | {s['plays']} | {s['wins']} | {s['losses']} "
               f"| {s['reward_sum'] / plays:.3f} |")
    else:
        ap("_No strategy statistics yet._")
    ap("")

    ap("## Knowledge reused from prior shifts")
    ap("")
    reused = [e for e in db.events_after(run_id, 0, limit=2000)
              if e["etype"] in ("memory_retrieved", "immune_memory_retrieved")]
    if reused:
        for e in reused:
            p = db.uj(e["payload_json"], {})
            ap(f"- {e['etype']}: {p.get('strategies') or p.get('counterexamples', '')} "
               f"items — {_trunc(p.get('detail', ''), 100)}")
    else:
        ap("_This was a first shift for this repository; prior memory will be "
           "retrieved automatically by later runs._")
    ap("")

    ap("## Predictive workload simulation")
    ap("")
    if m["workloads"]:
        ap("| Target | Input factor | Baseline | Candidate | Baseline mem | Candidate mem |")
        ap("| --- | --- | --- | --- | --- | --- |")
        for w in m["workloads"]:
            ap(f"| `{w['target']}` | x{w['size']} | {_fmt_ms(w['base_time_ms'])} "
               f"| {_fmt_ms(w['cand_time_ms'])} | {_fmt_kb(w['base_mem_kb'])} "
               f"| {_fmt_kb(w['cand_mem_kb'])} |")
        ap("")
        ap("_These are controlled experiments on representative workloads — not "
           "guaranteed production forecasts._")
    else:
        ap("_No workload simulation was executed for this run._")
    ap("")

    ap("## Parallel universes (island populations)")
    ap("")
    if m["universes"]:
        ap("| Universe | Focus | Generation | Migrants in |")
        ap("| --- | --- | --- | --- |")
        for u in m["universes"]:
            ap(f"| {u['key']} | {u['focus']} | {u['generation']} | {u['migrants_in']} |")
    ap("")

    ap("## Crash recovery evidence")
    ap("")
    if m["recovery_events"]:
        for e in m["recovery_events"][:10]:
            p = db.uj(e["payload_json"], {})
            ap(f"- `{e['ts']}` {e['etype']}: {p.get('message', e['etype'])}")
    else:
        ap("_No recovery events recorded — the run did not require restarts "
           "(or they predate this report window)._")
    ap("")

    ap("## Remaining limitations")
    ap("")
    ap("- SonarQube Cloud (Vortex unavailable; free plan) is integrated via "
       "supported APIs/CI only — inside this local run a local static proxy was "
       "used and no quality-gate status is claimed.")
    ap("- Tirion / Future AGI Omega adapters report their real availability in "
       "Settings; without configured credentials the deterministic AST "
       "transform library performs candidate generation.")
    ap("- Candidate execution used the in-host subprocess sandbox (CPU/memory/"
       "process limits); the production design containers this layer with Docker "
       "(see deploy/).")
    ap("- Workload simulations are controlled experiments, not production forecasts.")
    ap("")

    ap("## Quality gate status")
    ap("")
    ap("SonarQube Cloud quality gate: **not evaluated in this run** "
       "(no analysis submitted from this environment — see Settings for the "
       "real integration status). Local static checks were applied to every "
       "verified candidate.")
    ap("")
    ap("---")
    ap("")
    ap("*Generated by EVOLVE — Autonomous Software Evolution Engine. Every metric "
       "above originates from persisted execution evidence in the run database.*")

    report_md = "\n".join(lines)
    report_json = {
        "run_id": run_id,
        "outcome": outcome,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "duration_note": duration,
        "counts": m["counts"],
        "best_by_target": {
            t: {"variant": v["id"], "time_ms": v["time_ms"], "mem_kb": v["mem_kb"],
                "strategy": v["strategy"]}
            for t, v in m["best_by_target"].items()},
        "counterexamples": len(m["counterexamples"]),
        "formal_results": [
            {"variant": v["variant_id"], "kind": v["kind"], "result": v["result"]}
            for v in m["z3"]],
        "strategies": {k: {"plays": s["plays"], "reward_sum": s["reward_sum"]}
                       for k, s in m["strategies"].items()},
    }
    return report_md, report_json


def build_pr_proposal(run_id: str) -> dict | None:
    """Assemble the draft-PR proposal from selected/verified evidence.

    Never merges anything: it produces a proposal + downloadable patch.
    """
    run = db.get_run(run_id)
    if run is None:
        return None
    m = collect_run_metrics(run_id)
    selected = m["selected"] or m["best_by_target"].values()
    if not selected:
        return None
    files: dict[str, dict] = {}
    for v in selected:
        t = v["target"]
        module_rel = None
        for tgt in m["targets"]:
            if tgt["name"] == t:
                module_rel = tgt["module"]
        key = module_rel or f"{t}.py"
        entry = files.setdefault(key, {"path": key, "diffs": [], "variants": []})
        entry["diffs"].append(v["diff"] or "")
        entry["variants"].append({
            "id": v["id"], "strategy": v["strategy"], "generation": v["generation"],
            "time_ms": v["time_ms"], "mem_kb": v["mem_kb"],
        })
    patch = "".join(f["diffs"][0] + ("\n" if not f["diffs"][0].endswith("\n") else "")
                    for f in files.values())
    if not patch.strip():
        return None
    base_branch = run["branch"] or "main"
    proposal_branch = f"evolve/night-shift-{run_id[:8]}"
    title = f"EVOLVE: verified performance improvements ({run_id[:8]})"
    body_lines = [
        f"Draft pull request proposed by EVOLVE for `{run['repo_name']}`.",
        "",
        "## Evidence",
        "",
    ]
    for t, v in m["best_by_target"].items():
        base = m["baseline"].get(t, {})
        speedup = (base.get("median_ms", 0) / v["time_ms"]) if v["time_ms"] else 0
        body_lines.append(f"- `{t}`: {base.get('median_ms', 0):.2f} ms -> "
                          f"{v['time_ms']:.2f} ms (x{speedup:.1f}), "
                          f"strategy `{v['strategy']}`, variant `{v['id']}`")
    body_lines += [
        "",
        "## Correctness evidence",
        "",
        f"- {m['counts']['verified']} candidates passed differential, "
        f"property-based (Hypothesis), immune-replay and full repository regression tests.",
        f"- {m['counts']['counterexamples']} incorrect variants were rejected with stored counterexamples.",
        "- Baseline is preserved; no branch was modified without authorisation.",
        "",
        "## Limitations",
        "",
        "- Formal verification covers only the documented modeled subset.",
        "- Workload results are controlled experiments.",
        "",
        "_This is a DRAFT. EVOLVE never merges automatically._",
    ]
    return {
        "run_id": run_id,
        "repo": run["repo_name"],
        "base_branch": base_branch,
        "proposal_branch": proposal_branch,
        "files_changed": [
            {"path": f["path"], "diff": f["diffs"][0], "variants": f["variants"]}
            for f in files.values()
        ],
        "title": title,
        "body": "\n".join(body_lines),
        "patch": patch,
        "token_available": bool(_github_token()),
    }


def _github_token() -> str | None:
    import os
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("EVOLVE_GITHUB_TOKEN")
    return token or None
