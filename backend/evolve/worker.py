"""Worker — the autonomous evolutionary loop, executed as a durable subprocess.

Invoked as:  python3 -m backend.evolve.worker --run-id <id>

Design for unattended execution:
- All state lives in SQLite (WAL) — the loop can die at any point and the
  orchestrator respawns it; it restores the latest durable checkpoint and
  continues at the next generation. Idempotency: variant fingerprints and
  per-generation checkpoint sequences prevent duplicate experiments, reports
  and pull requests.
- Heartbeats (runs.heartbeat_at) prove liveness to the orchestrator watchdog.
- Control flags (runs.status = paused / stopping) are polled between phases so
  pause/resume/stop respond within seconds without killing evidence.
- The run's lifecycle is fully independent of any browser connection.

Agents (logical roles over one worker process + sandbox subprocess pool):
Scout, Architect, Mutator, Breeder, Guardian, Adversary, Mathematician,
Benchmark Engineer, Oracle, Judge, Historian, Strategist, Reporter.
"""
from __future__ import annotations

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from backend.evolve import bandit, db, pareto  # noqa: E402
from backend.evolve.benchmarking import bench_function, bench_module_fn, improvement_factor  # noqa: E402
from backend.evolve.config import (  # noqa: E402
    GENERATION_INTERVALS,
    ISLANDS,
    PATCHES_DIR,
    WORKSPACES_DIR,
)
from backend.evolve.discovery import discover, workload_calls  # noqa: E402
from backend.evolve.mutator import crossover as mutator_crossover  # noqa: E402
from backend.evolve.mutator import find_fn_block, mutate, unified_diff  # noqa: E402
from backend.evolve.reporting import build_report, build_pr_proposal  # noqa: E402
from backend.evolve.sandbox import temp_variant_file, write_harness  # noqa: E402
from backend.evolve.strategies import STRATEGY_INDEX  # noqa: E402
from backend.evolve.verification import (  # noqa: E402
    Z3Modeler,
    generate_edge_and_fuzz_cases,
    infer_arg_specs,
    run_differential,
    run_property,
    write_verify_harness,
)
from backend.evolve.workloads import prepare_candidate_module, scaling_slope, simulate_scaling  # noqa: E402

CHECK_EVERY_S = 1.0
HEARTBEAT_EVERY_S = 3.0
SUPERVISOR_PID = int(os.environ.get("EVOLVE_SUPERVISOR_PID", os.getpid()))


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


class Worker:
    def __init__(self, run_id: str):
        self.run_id = run_id
        run = db.get_run(run_id)
        if run is None:
            raise SystemExit(f"run {run_id} not found")
        self.run_row = run
        self.config = db.uj(run["config_json"], {})
        self.workspace = WORKSPACES_DIR / run_id
        self.pool = ThreadPoolExecutor(max_workers=int(self.config.get("workers", 3)))
        self.z3 = Z3Modeler()
        self.counters = db.uj(run["counters_json"], {}) or {}
        self.checkpoint_seq = 0
        self.last_heartbeat = 0.0
        self.started_monotonic: float | None = None
        self.targets: list[dict] = []

    # ------------------------------------------------------------- plumbing

    def emit(self, agent: str, etype: str, payload: dict | None = None) -> None:
        db.emit_event(self.run_id, agent, etype, payload)

    def heartbeat(self, **run_fields) -> None:
        t = time.monotonic()
        if t - self.last_heartbeat >= HEARTBEAT_EVERY_S or run_fields:
            db.update_run(self.run_id, heartbeat_at=now(),
                          worker_pid=SUPERVISOR_PID, **run_fields)
            self.last_heartbeat = t

    def bump(self, key: str, delta: int = 1) -> int:
        self.counters[key] = self.counters.get(key, 0) + delta
        return self.counters[key]

    def update_counters(self) -> None:
        db.update_run(self.run_id, counters_json=db.j(self.counters))

    def status(self) -> str:
        run = db.get_run(self.run_id)
        return run["status"] if run else "failed"

    def wait_if_paused(self) -> bool:
        """Returns False when the run must stop; blocks while paused."""
        while True:
            st = self.status()
            if st == "paused":
                self.heartbeat()
                time.sleep(CHECK_EVERY_S)
                continue
            return st not in ("stopping", "stopped", "failed")

    def checkpoint(self, state: dict) -> None:
        self.checkpoint_seq += 1
        db.checkpoint_save(self.run_id, self.checkpoint_seq, state)

    def elapsed_s(self) -> float:
        if self.started_monotonic is None:
            return 0.0
        return time.monotonic() - self.started_monotonic

    def budget_left(self) -> bool:
        duration_s = int(self.config.get("duration_minutes", 8)) * 60
        if self.elapsed_s() >= duration_s:
            return False
        if self.counters.get("variants", 0) >= int(self.config.get("max_candidates", 60)):
            self.emit("Architect", "budget", {"reason": "max candidates reached"})
            return False
        if self.counters.get("generation", 0) >= int(self.config.get("max_generations", 6)):
            self.emit("Architect", "budget", {"reason": "max generations reached"})
            return False
        return True

    # -------------------------------------------------------------- phases

    def ensure_pristine(self) -> Path:
        """Maintain a pristine copy of all workspace Python sources.

        Created on first run; on every worker start (including crash
        recovery) the workspace is restored from it — a SIGKILL during a
        module-swap regression test can leave a candidate file swapped in,
        and this guarantees the next worker resumes from clean sources.
        """
        pristine = self.workspace / ".evolve" / "pristine"
        pristine.mkdir(parents=True, exist_ok=True)
        py_files = [p for p in self.workspace.rglob("*.py")
                    if ".evolve" not in p.parts and "__pycache__" not in p.parts]
        if not any(pristine.rglob("*.py")):
            for f in py_files:
                dest = pristine / f.relative_to(self.workspace)
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(f, dest)
        else:
            for f in pristine.rglob("*.py"):
                dest = self.workspace / f.relative_to(pristine)
                if not dest.exists() or dest.read_text(encoding="utf-8") != f.read_text(encoding="utf-8"):
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(f, dest)
        self.emit("System", "workspace_reconciled", {
            "message": "workspace sources reconciled against pristine snapshot"})
        return pristine

    def restore_or_init(self) -> dict:
        cp = db.checkpoint_latest(self.run_id)
        if cp:
            state = db.uj(cp["state_json"], {}) or {}
            self.checkpoint_seq = cp["seq"]
            self.emit("System", "recovery", {
                "message": f"restored durable checkpoint #{cp['seq']} "
                           f"(generation {state.get('generation', 0)})",
                "phase": state.get("phase"),
            })
            return state
        return {"phase": "discovery", "generation": 0, "targets_done": False,
                "baseline_done": False, "memory_done": False}

    def run(self) -> None:
        run = db.get_run(self.run_id)
        db.update_run(self.run_id, status="running", worker_pid=SUPERVISOR_PID,
                      heartbeat_at=now())
        started_at = run.get("started_at") or now()
        db.update_run(self.run_id, started_at=started_at)
        # wall-clock budget anchored to the original start (survives recovery)
        started_epoch = datetime.fromisoformat(started_at).timestamp()
        self.started_monotonic = time.monotonic() - (time.time() - started_epoch)

        self.emit("System", "worker_started", {"pid": os.getpid(),
                                               "omega_workflow": os.environ.get("EVOLVE_OMEGA_WORKFLOW") == "1",
                                               "workspace": str(self.workspace)})
        self.ensure_pristine()
        write_harness(self.workspace)
        write_verify_harness(self.workspace)
        state = self.restore_or_init()

        try:
            # -------- Phase: discovery (Scout) --------
            if not state.get("targets_done"):
                db.update_run(self.run_id, phase="discovery")
                self.emit("Scout", "phase", {"phase": "discovery"})
                targets = discover(self.workspace)
                if not targets:
                    raise RuntimeError("no optimisation targets discovered — "
                                       "is this a Python repository with functions?")
                kept = []
                for t in targets[:12]:
                    db.insert_target_row(self.run_id, t)
                    if t["safe_strategies"] or t["risky_strategies"]:
                        kept.append(t)
                state["targets"] = kept
                state["targets_done"] = True
                self.emit("Scout", "targets_discovered", {
                    "count": len(targets),
                    "transformable": len(kept),
                    "top": [{"name": t["name"], "score": t["score"],
                             "reason": t["reason"]} for t in kept[:5]],
                })
                self.checkpoint(state)

            targets = state["targets"]
            self.targets = targets

            # -------- Phase: baseline profiling + benchmarks --------
            if not state.get("baseline_done"):
                db.update_run(self.run_id, phase="baseline")
                self.emit("BenchmarkEngineer", "phase", {"phase": "baseline benchmarks"})
                calls = workload_calls(self.workspace)
                baseline = {}
                for t in targets:
                    fn = t["name"]
                    if fn not in calls:
                        continue
                    args, kwargs = calls[fn]
                    res = bench_function(self.workspace, Path(t["module_path"]), fn,
                                         [(args, kwargs)])
                    if res.get("ok"):
                        baseline[fn] = {
                            "median_ms": res["median_ms"],
                            "samples_ms": res["samples_ms"],
                            "peak_mem_kb": res["peak_mem_kb"],
                        }
                        db.update_target_baseline(self.run_id, fn,
                                                  res["median_ms"], res["peak_mem_kb"])
                        self.emit("BenchmarkEngineer", "baseline", {
                            "target": fn, "median_ms": res["median_ms"],
                            "peak_mem_kb": res["peak_mem_kb"]})
                    else:
                        self.emit("BenchmarkEngineer", "baseline_failed", {
                            "target": fn, "error": res.get("detail")})
                state["baseline"] = baseline
                state["workload_calls"] = {k: [list(v[0]), dict(v[1])]
                                           for k, v in calls.items() if k in baseline}
                state["baseline_done"] = True
                db.update_run(self.run_id, baseline_json=db.j(baseline))
                self.checkpoint(state)

            baseline = state["baseline"]
            wl_calls = {k: (tuple(v[0]), dict(v[1]))
                        for k, v in state.get("workload_calls", {}).items()}
            targets = [t for t in targets if t["name"] in baseline]
            if not targets:
                raise RuntimeError("no targets with runnable workloads — cannot benchmark")

            # -------- Phase: memory retrieval (Historian) --------
            if not state.get("memory_done"):
                repo_key = self.run_row["repo_name"]
                stats = db.strategy_stats(repo_key)
                if self.config.get("reuse_memory", True) and stats:
                    self.emit("Historian", "memory_retrieved", {
                        "source": "strategy memory",
                        "strategies": len(stats),
                        "detail": {k: {"plays": v["plays"], "reward_sum": v["reward_sum"]}
                                   for k, v in list(stats.items())[:10]},
                    })
                prior_cex = db.counterexamples_from_prior_runs(repo_key, self.run_id)
                if self.config.get("reuse_memory", True) and prior_cex:
                    self.emit("Historian", "immune_memory_retrieved", {
                        "source": "immune memory",
                        "counterexamples": len(prior_cex),
                        "detail": "stored counterexamples will be replayed against every candidate",
                    })
                state["prior_counterexamples"] = prior_cex
                state["memory_done"] = True
                self.checkpoint(state)

            prior_cex = state.get("prior_counterexamples", [])

            # -------- Phase: islands (parallel universes) --------
            existing = {u["key"] for u in db.universes_for_run(self.run_id)}
            for key, meta in ISLANDS.items():
                if key not in existing:
                    db.universe_upsert(self.run_id, key, focus=meta["focus"],
                                       status="running")

            # -------- bandit state (Strategist) --------
            repo_key = self.run_row["repo_name"]
            bandit_stats: dict[str, dict] = {}
            if self.config.get("reuse_memory", True):
                for k, v in db.strategy_stats(repo_key).items():
                    bandit_stats[k] = {"plays": v["plays"], "wins": v["wins"],
                                       "losses": v["losses"], "reward_sum": v["reward_sum"]}
            for k, v in (state.get("bandit_stats") or {}).items():
                bandit_stats[k] = v

            # -------- main evolutionary loop --------
            db.update_run(self.run_id, phase="evolution")
            start_generation = state.get("generation", 0)
            for island_key in ISLANDS:
                db.universe_upsert(self.run_id, island_key, generation=start_generation)

            while self.budget_left():
                if not self.wait_if_paused():
                    self.emit("System", "stopped_by_control", {})
                    break
                gen = int(state.get("generation", 0)) + 1
                state["generation"] = gen
                db.update_run(self.run_id, generation=gen)
                self.counters["generation"] = gen
                gen_t0 = time.monotonic()
                self.emit("Architect", "generation_start",
                          {"generation": gen, "elapsed_s": round(self.elapsed_s(), 1)})

                pool_size = int(self.config.get("population_size", 10))
                new_variants: list[dict] = []

                # --- 1/2: Mutator — strategy selection via bandit, per island ---
                island_keys = list(ISLANDS.keys())
                for island_index, island_key in enumerate(island_keys):
                    if not self.wait_if_paused():
                        break
                    target = self._pick_target(targets, gen, island_key, baseline,
                                               offset=island_index)
                    if target is None:
                        continue
                    variant = self._generate_variant(target, island_key, gen,
                                                     bandit_stats, wl_calls,
                                                     rotate_by=island_index)
                    if variant:
                        new_variants.append(variant)

                # --- 3: Breeder — genetic crossover of verified parents ---
                if gen % GENERATION_INTERVALS["crossover_every"] == 0:
                    offspring = self._crossover(targets, gen, wl_calls, bandit_stats)
                    new_variants.extend(offspring)

                # --- 4-8: Guardian + Adversary — adversarial verification ---
                survivors = self._verify_candidates(new_variants, prior_cex,
                                                    wl_calls, targets)

                # --- 9: Mathematician — formal verification ---
                self._formal_verification(survivors, targets, bandit_stats)

                # --- 10-11: quality gate (local static analysis) ---
                self._quality_gate(survivors)

                # --- 12: Benchmark Engineer ---
                self._benchmark(survivors, baseline, wl_calls, bandit_stats)

                # --- 13: Judge — eligibility + Pareto selection per island ---
                self._select(survivors, gen)

                # --- migration between universes ---
                if gen % GENERATION_INTERVALS["migration_every"] == 0:
                    self._migrate(gen)

                # --- Historian + Strategist: persist knowledge & rewards ---
                self._persist_strategies(repo_key, bandit_stats)
                state["bandit_stats"] = bandit_stats

                self.update_counters()
                db.universe_upsert(self.run_id, "performance", generation=gen)
                for key in ISLANDS:
                    db.universe_upsert(self.run_id, key, generation=gen)
                self.checkpoint(state)
                self.emit("Architect", "generation_complete", {
                    "generation": gen,
                    "new_variants": len(new_variants),
                    "survivors": len(survivors),
                    "duration_s": round(time.monotonic() - gen_t0, 2),
                    "elapsed_s": round(self.elapsed_s(), 1),
                })

            # -------- Finalise --------
            stopped_early = self.status() in ("stopping", "stopped")
            db.update_run(self.run_id, phase="reporting")
            self.emit("Reporter", "phase", {"phase": "final selection + report"})
            outcome = self._finalise(targets, baseline, wl_calls, stopped_early)
            db.update_run(self.run_id, status="stopped" if stopped_early else "completed", outcome=outcome,
                          finished_at=now(), phase="completed",
                          worker_pid=None)
            self.emit("Reporter", "run_completed", {"outcome": outcome})

        except Exception as e:  # fatal worker error
            import traceback
            err = f"{type(e).__name__}: {e}"
            self.emit("System", "worker_error", {"error": err,
                                                 "trace": traceback.format_exc()[-1500:]})
            db.update_run(self.run_id, status="failed", error=err,
                          outcome="failed", finished_at=now(), phase="failed")
        finally:
            self.pool.shutdown(wait=False, cancel_futures=True)

    # ------------------------------------------------------------ helpers

    def _pick_target(self, targets, gen, island_key, baseline, offset: int = 0) -> dict | None:
        """Islands rotate through ranked targets with a per-island offset so the
        universes explore different functions in the same generation."""
        order = {
            "performance": ["time"], "memory": ["memory"], "reliability": ["risk"],
            "maintainability": ["complexity"], "scalability": ["impact"],
        }
        key = order.get(island_key, ["time"])
        scored = sorted(targets, key=lambda t: (-t.get(key[0], t.get("score", 0)), t["name"]))
        if not scored:
            return None
        idx = (gen - 1 + offset * 2) % len(scored)
        return scored[idx]

    def _generate_variant(self, target, island_key, gen, bandit_stats, wl_calls,
                          rotate_by: int = 0) -> dict | None:
        if self.counters.get("variants", 0) >= int(self.config.get("max_candidates", 60)):
            return None
        name = target["name"]
        matching = target["safe_strategies"] + target["risky_strategies"]
        if rotate_by and len(matching) > 1:
            r = rotate_by % len(matching)
            matching = matching[r:] + matching[:r]
        if not matching:
            self.emit("Mutator", "no_applicable_strategy",
                      {"target": name,
                       "detail": "deterministic transform library has no matching "
                                 "pattern for this function; Tirion adapter not configured"})
            return None
        key, scores = bandit.ucb1({k: bandit_stats.get(k, {"plays": 0, "reward_sum": 0.0})
                                   for k in matching})
        if not key:
            return None
        strategy = STRATEGY_INDEX[key]
        src_mod = Path(target["module_path"])
        result = mutate(src_mod, name, strategy)
        if result is None:
            self.emit("Mutator", "mutation_not_applicable",
                      {"target": name, "strategy": key})
            bandit.update(bandit_stats, key, 0.0)  # attempted, produced nothing
            return None
        fingerprint = hashlib.sha256(result["variant_text"].encode()).hexdigest()[:16]
        existing = [v for v in db.variants_for_run(self.run_id)
                    if v["source_fingerprint"] == fingerprint]
        if existing:
            ex = existing[0]
            if ex["status"] == "pending":
                # candidate from an interrupted generation (crash recovery):
                # re-verify it instead of creating a duplicate experiment
                return {"id": ex["id"], "target": name, "strategy": key,
                        "island": ex["island"], "generation": ex["generation"],
                        "module_path": target["module_path"],
                        "variant_text": ex["source"], "diff": ex["diff"],
                        "complexity": ex["complexity"] or 1,
                        "strategy_kind": ex["strategy_kind"], "status": "pending"}
            self.emit("Mutator", "duplicate_suppressed", {
                "target": name, "strategy": key,
                "matches": ex["id"],
                "detail": "identical implementation already in the gene pool"})
            return None
        cid = db.new_id("c")
        db.insert_variant({
            "id": cid, "run_id": self.run_id, "target": name,
            "generation": gen, "strategy": key, "strategy_kind": "mutation",
            "island": island_key, "parents_json": [],
            "ancestry_json": [{"gen": 0, "id": "baseline", "label": "original"}],
            "diff": result["diff"], "source": result["variant_text"],
            "source_fingerprint": fingerprint, "status": "pending",
            "complexity": result["complexity"],
            "created_at": now(), "is_pareto": 0, "selected": 0,
            "reject_reason": None, "decision_note": None,
            "time_ms": None, "mem_kb": None, "samples_json": None,
            "quality_json": None,
        })
        self.bump("variants")
        self.emit("Mutator", "variant_created", {
            "id": cid, "target": name, "strategy": key, "kind": strategy.kind,
            "category": strategy.category, "island": island_key,
            "generation": gen, "description": strategy.description,
        })
        return {"id": cid, "target": name, "strategy": key, "island": island_key,
                "generation": gen, "module_path": target["module_path"],
                "variant_text": result["variant_text"], "diff": result["diff"],
                "complexity": result["complexity"], "strategy_kind": "mutation",
                "status": "pending"}

    def _crossover(self, targets, gen, wl_calls, bandit_stats) -> list[dict]:
        """Breeder: combine compatible verified parents into offspring."""
        verified = [v for v in db.variants_for_run(self.run_id)
                    if v["status"] == "verified"]
        by_target: dict[str, list[dict]] = {}
        for v in verified:
            by_target.setdefault(v["target"], []).append(v)
        offspring = []
        for target in targets:
            if self.counters.get("variants", 0) >= int(self.config.get("max_candidates", 60)):
                break
            name = target["name"]
            parents = by_target.get(name, [])
            if len(parents) < 2:
                continue
            # prefer parents from different universes (cross-universe crossover)
            parents.sort(key=lambda v: v["island"])
            a, b = parents[0], parents[-1]
            if a["id"] == b["id"]:
                continue
            src_a, src_b = a["source"], b["source"]
            block = find_fn_block(src_a, name)
            if block is None:
                continue
            fn_a_text = block[2]
            strategy_b = STRATEGY_INDEX.get(b["strategy"])
            if strategy_b is None or a["strategy"] == b["strategy"]:
                continue
            if a["strategy_kind"] != "mutation" and b["strategy_kind"] != "mutation":
                continue
            res = mutator_crossover(src_a, src_b, name, strategy_b)
            if res is None:
                self.emit("Breeder", "crossover_conflict", {
                    "parents": [a["id"], b["id"]], "target": name,
                    "detail": f"strategy '{b['strategy']}' pattern no longer matches "
                              f"parent A's transformed source — incompatible patch sets",
                })
                continue
            fingerprint = hashlib.sha256(res["variant_text"].encode()).hexdigest()[:16]
            dupes = [v for v in db.variants_for_run(self.run_id)
                     if v["source_fingerprint"] == fingerprint]
            if dupes:
                continue
            cid = db.new_id("c")
            ancestry = []
            for p in (a, b):
                ancestry.append({"gen": p["generation"], "id": p["id"],
                                 "label": f"{p['strategy']} (gen {p['generation']})",
                                 "island": p["island"]})
            db.insert_variant({
                "id": cid, "run_id": self.run_id, "target": name,
                "generation": gen, "strategy": f"{a['strategy']}+{b['strategy']}",
                "strategy_kind": "crossover",
                "island": a["island"], "parents_json": [a["id"], b["id"]],
                "ancestry_json": ancestry,
                "diff": unified_diff(self._original_module_text(a), res["variant_text"],
                                     "a/original", "b/offspring"),
                "source": res["variant_text"], "source_fingerprint": fingerprint,
                "status": "pending", "complexity": target.get("complexity", 3),
                "created_at": now(), "is_pareto": 0, "selected": 0,
                "reject_reason": None, "decision_note": None,
                "time_ms": None, "mem_kb": None, "samples_json": None,
                "quality_json": None,
            })
            self.bump("variants")
            self.bump("crossovers")
            self.emit("Breeder", "offspring_created", {
                "id": cid, "target": name, "parents": [a["id"], b["id"]],
                "inherited": [a["strategy"], b["strategy"]],
                "cross_universe": a["island"] != b["island"],
                "generation": gen,
            })
            offspring.append({"id": cid, "target": name,
                              "strategy": f"{a['strategy']}+{b['strategy']}",
                              "island": a["island"], "generation": gen,
                              "module_path": target["module_path"],
                              "variant_text": res["variant_text"],
                              "diff": "", "complexity": target.get("complexity", 3),
                              "strategy_kind": "crossover", "status": "pending"})
        return offspring

    def _original_module_text(self, variant_row) -> str:
        for t in self.targets:
            if t["name"] == variant_row["target"]:
                return Path(t["module_path"]).read_text(encoding="utf-8")
        return ""

    def _verify_candidates(self, candidates, prior_cex, wl_calls, targets) -> list[dict]:
        """Guardian + Adversary: differential, property-based, immune replay,
        then full repository regression tests. Wrong code dies here."""
        if not candidates:
            return []
        self.emit("Guardian", "phase", {"phase": "adversarial verification",
                                        "candidates": len(candidates)})
        target_src = {t["name"]: Path(t["module_path"]) for t in targets}
        param_kinds = {t["name"]: infer_arg_specs(t["name"], wl_calls[t["name"]][0])
                       for t in targets if t["name"] in wl_calls}

        def one(cand):
            name = cand["target"]
            base_mod = target_src[name]
            cand_mod = temp_variant_file(self.workspace, name, cand["id"][:8],
                                         cand["variant_text"])
            calls = generate_edge_and_fuzz_cases(name, *wl_calls[name])
            diff_res = run_differential(self.workspace, base_mod, cand_mod, name, calls)
            if not diff_res.get("ok"):
                return cand, "fail", {"kind": "differential",
                                      "detail": diff_res.get("detail", "harness error")}
            if diff_res.get("mismatches"):
                return cand, "counterexample", {"kind": "differential",
                                                "mismatch": diff_res["mismatches"][0]}
            specs = param_kinds.get(name, [])
            prop_res = run_property(self.workspace, base_mod, cand_mod, name, specs)
            if prop_res.get("mismatches"):
                return cand, "counterexample", {"kind": "property",
                                                "mismatch": prop_res["mismatches"][0]}
            if prior_cex:
                replay_calls = [(db.uj(c["input_json"], []), {})
                                for c in prior_cex if c["target"] == name]
                replay_calls = [c for c in replay_calls if c[0]]
                if replay_calls:
                    replay = run_differential(self.workspace, base_mod, cand_mod,
                                              name, replay_calls)
                    if replay.get("mismatches"):
                        return cand, "counterexample", {
                            "kind": "immune_replay",
                            "mismatch": replay["mismatches"][0],
                            "note": "historical counterexample replayed from immune memory"}
            return cand, "pass", {"kind": "behavioural", "cases": len(calls),
                                  "property_examples": prop_res.get("examples", 0)}

        futures = [self.pool.submit(one, c) for c in candidates]
        survivors = []
        for fut in as_completed(futures):
            cand, verdict, evidence = fut.result()
            if verdict == "pass":
                survivors.append(cand)
                db.update_variant(cand["id"], status="testing",
                                  decision_note=db.j(evidence))
                self.emit("Guardian", "behavioural_pass", {
                    "id": cand["id"], "target": cand["target"],
                    "cases": evidence.get("cases"),
                    "property_examples": evidence.get("property_examples"),
                })
            else:
                mismatch = evidence.get("mismatch", {})
                self._record_rejection(cand, evidence["kind"], mismatch,
                                       evidence.get("note"))
        # regression tests (full repo suite) — sequential, module swap is exclusive
        final = []
        for cand in survivors:
            if not self.wait_if_paused():
                break
            ok, detail = self._run_regression(cand, target_src[cand["target"]])
            db.insert_verification_row(self.run_id, cand["id"], "regression",
                                       "pass" if ok else "fail", detail)
            if ok:
                final.append(cand)
                self.emit("Guardian", "regression_pass", {"id": cand["id"]})
            else:
                self._record_rejection(cand, "regression", {"detail": detail})
        return final

    def _run_regression(self, cand, base_mod: Path) -> tuple[bool, str]:
        """Swap the target module to the candidate implementation and run the
        repository's full test suite; restore from the pristine snapshot
        afterwards (always — even on crash, recovery re-reconciles)."""
        try:
            base_mod.write_text(cand["variant_text"], encoding="utf-8")
            proc = subprocess.run(
                [sys.executable, "-m", "pytest", "tests/", "-q", "--no-header",
                 "-p", "no:cacheprovider"],
                cwd=str(self.workspace), capture_output=True, text=True, timeout=120,
                env={"PATH": os.environ.get("PATH", "/usr/bin:/bin"),
                     "PYTHONPATH": str(self.workspace), "HOME": str(self.workspace),
                     "PYTHONDONTWRITEBYTECODE": "1"},
            )
            tail = (proc.stdout or "").strip().splitlines()
            summary = tail[-1] if tail else f"exit {proc.returncode}"
            return proc.returncode == 0, summary
        except subprocess.TimeoutExpired:
            return False, "pytest timed out after 120s"
        finally:
            pristine = self.workspace / ".evolve" / "pristine" / base_mod.relative_to(self.workspace)
            if pristine.exists():
                shutil.copy2(pristine, base_mod)

    def _record_rejection(self, cand, kind, mismatch, note=None) -> None:
        reason_map = {
            "differential": "differential test mismatch",
            "property": "property-based test mismatch",
            "immune_replay": "known counterexample replayed from immune memory",
            "regression": "repository regression test failure",
            "z3": "formal counterexample (Z3)",
        }
        db.update_variant(cand["id"], status="rejected",
                          reject_reason=reason_map.get(kind, kind),
                          decision_note=db.j({"kind": kind, "mismatch": mismatch,
                                              "note": note}))
        self.bump("rejected")
        # counterexample rows are only for candidates with a concrete
        # failing input; regression failures have no single input
        has_input = bool(mismatch.get("args")) or bool(mismatch.get("counterexample"))
        if has_input:
            cex_row = {
                "run_id": self.run_id, "variant_id": cand["id"], "target": cand["target"],
                "input_json": db.j({"args": mismatch.get("args", []),
                                    "kwargs": mismatch.get("kwargs", {}),
                                    "counterexample": mismatch.get("counterexample")}),
                "expected_json": db.j(mismatch.get("base", {}).get("value")),
                "actual_json": db.j(mismatch.get("cand", {}).get("value")),
                "property": f"{kind}: outputs must match the original implementation",
                "source": "adversary" if kind != "immune_replay" else "immune_replay",
                "created_at": now(),
            }
            db.insert_counterexample(cex_row)
            db.insert_verification_row(self.run_id, cand["id"], kind, "fail",
                                       db.j(mismatch), cex=True)
            self.bump("counterexamples")
        else:
            db.insert_verification_row(self.run_id, cand["id"], kind, "fail",
                                       db.j(mismatch))
        self.emit("Adversary", "candidate_rejected", {
            "id": cand["id"], "target": cand["target"], "strategy": cand["strategy"],
            "kind": kind, "input": mismatch.get("args"),
            "expected": mismatch.get("base", {}).get("value"),
            "actual": mismatch.get("cand", {}).get("value"),
            "note": note,
        })

    def _formal_verification(self, survivors, targets, bandit_stats) -> None:
        """Mathematician: Z3 equivalence over the documented domain."""
        if not survivors:
            return
        self.emit("Mathematician", "phase", {"phase": "formal verification"})
        verified_variants = {v["id"]: v for v in db.variants_for_run(self.run_id)
                             if v["status"] == "verified"}
        wl_calls = workload_calls(self.workspace)
        for cand in survivors:
            name = cand["target"]
            kinds = infer_arg_specs(name, wl_calls[name][0]) if name in wl_calls else None
            base_src = self._fn_source(name)
            cand_src = self._fn_source_from_variant(cand["variant_text"], name)
            if base_src is None or cand_src is None:
                continue
            res = self.z3.verify_equivalence(base_src, cand_src, kinds)
            status = res["status"]
            if status == "unsat":
                db.insert_verification_row(self.run_id, cand["id"], "z3", "unsat",
                                           res["detail"])
                self.emit("Mathematician", "formal_equivalence", {
                    "id": cand["id"], "target": name, "status": "unsat",
                    "assumptions": res["assumptions"]})
            elif status == "sat":
                cex = res.get("counterexample", {})
                db.insert_verification_row(self.run_id, cand["id"], "z3", "sat",
                                           res["detail"], cex=db.j(cex))
                self._record_rejection(cand, "z3",
                                       {"args": [cex.get(p) for p in sorted(cex)],
                                        "counterexample": cex,
                                        "base": {"value": "(original semantics)"},
                                        "cand": {"value": "(candidate semantics)"}})
                continue
            else:
                db.insert_verification_row(self.run_id, cand["id"], "z3", status,
                                           res["detail"])
                self.emit("Mathematician", "formal_inconclusive", {
                    "id": cand["id"], "target": name, "status": status,
                    "detail": res["detail"]})
            # cross-candidate modelling: compare against a verified sibling
            siblings = [v for vid, v in verified_variants.items()
                        if v["target"] == name and v["id"] != cand["id"]]
            if siblings and kinds and all(k == "int" for k in kinds):
                sib = siblings[-1]
                sib_src = self._fn_source_from_variant(sib["source"], name)
                r2 = self.z3.verify_equivalence(sib_src, cand_src, kinds)
                db.insert_verification_row(self.run_id, cand["id"], "z3_pair",
                                           r2["status"], f"vs verified {sib['id']}: {r2['detail']}",
                                           cex=db.j(r2.get("counterexample")) if r2.get("counterexample") else None)
                if r2["status"] == "sat":
                    self.emit("Mathematician", "formal_pair_counterexample", {
                        "id": cand["id"], "vs": sib["id"], "target": name,
                        "counterexample": r2.get("counterexample")})

    def _fn_source(self, fn_name: str) -> str | None:
        for t in self.targets:
            if t["name"] == fn_name:
                src = Path(t["module_path"]).read_text(encoding="utf-8")
                return self._extract_fn(src, fn_name)
        return None

    def _fn_source_from_variant(self, variant_text: str, fn_name: str) -> str | None:
        return self._extract_fn(variant_text, fn_name)

    @staticmethod
    def _extract_fn(module_text: str, fn_name: str) -> str | None:
        block = find_fn_block(module_text, fn_name)
        return block[2] if block else None

    def _quality_gate(self, survivors) -> None:
        """Local static quality proxy (SonarQube Cloud integration unavailable
        in this sandbox — see Settings; never displays a fake quality-gate pass)."""
        for cand in survivors:
            src = cand["variant_text"]
            q = {
                "analyzer": "local static proxy (SonarQube Cloud: not available here)",
                "lines": len(src.splitlines()),
                "max_line_length": max((len(l) for l in src.splitlines()), default=0),
                "has_docstring": '"""' in src or "'''" in src,
                "todo_markers": src.count("TODO") + src.count("FIXME"),
            }
            passed = q["max_line_length"] <= 120 and q["todo_markers"] == 0
            cand["quality"] = q
            db.update_variant(cand["id"], quality_json=db.j(q))
            db.insert_verification_row(self.run_id, cand["id"], "quality",
                                       "pass" if passed else "fail",
                                       "local static checks")

    def _benchmark(self, survivors, baseline, wl_calls, bandit_stats) -> None:
        if not survivors:
            return
        self.emit("BenchmarkEngineer", "phase",
                  {"phase": "benchmarking", "candidates": len(survivors)})

        def one(cand):
            name = cand["target"]
            args, kwargs = wl_calls[name]
            return cand, bench_module_fn(self.workspace, cand["variant_text"],
                                         Path(cand["module_path"]), name,
                                         [(args, kwargs)])

        futures = [self.pool.submit(one, c) for c in survivors]
        for fut in as_completed(futures):
            cand, res = fut.result()
            if not res.get("ok"):
                db.update_variant(cand["id"], status="rejected",
                                  reject_reason="benchmark failure",
                                  decision_note=db.j(res))
                self.bump("rejected")
                self.emit("BenchmarkEngineer", "benchmark_failed",
                          {"id": cand["id"], "error": res.get("detail")})
                continue
            base = baseline.get(cand["target"], {})
            base_ms = base.get("median_ms", 0.0)
            base_mem = base.get("peak_mem_kb", 0.0)
            better, note = _statistically_better(base.get("samples_ms", []),
                                                 res["samples_ms"])
            db.update_variant(cand["id"], time_ms=res["median_ms"],
                              mem_kb=res["peak_mem_kb"],
                              samples_json=db.j(res))
            self.bump("benchmarks")
            self.emit("BenchmarkEngineer", "benchmark_result", {
                "id": cand["id"], "target": cand["target"],
                "baseline_ms": base_ms, "candidate_ms": res["median_ms"],
                "speedup": improvement_factor(base_ms, res["median_ms"]),
                "baseline_mem_kb": base_mem, "candidate_mem_kb": res["peak_mem_kb"],
                "samples": res["reps"], "verdict": note,
            })
            reward = bandit.reward_for(base_ms, res["median_ms"],
                                       mem_gain=max(0.0, (base_mem - res["peak_mem_kb"]) / max(base_mem, 1.0)),
                                       valid=True)
            strategy_keys = cand["strategy"].split("+")
            for sk in strategy_keys:
                bandit.update(bandit_stats, sk, reward)
            db.update_variant(cand["id"], status="verified",
                              decision_note=db.j({"benchmark": note,
                                                  "statistically_better": better,
                                                  "reward": reward}))

    def _select(self, survivors, gen) -> None:
        """Judge: Pareto ranking per island; correctness already enforced."""
        if not survivors:
            return
        by_island: dict[str, list[dict]] = {}
        for c in survivors:
            by_island.setdefault(c["island"], []).append(c)
        for island, cands in by_island.items():
            points = []
            for c in cands:
                v = db.get_variant(c["id"])
                if v and v["time_ms"] is not None:
                    points.append({"id": c["id"], "time": v["time_ms"],
                                   "memory": v["mem_kb"] or 0.0,
                                   "complexity": v["complexity"] or 1.0,
                                   "ref": c})
            if not points:
                continue
            front = pareto.pareto_front(points, ("time", "memory", "complexity"))
            for p in front:
                db.update_variant(p["id"], is_pareto=1)
            self.emit("Judge", "pareto_front", {
                "island": island, "generation": gen,
                "front": [p["id"] for p in front],
                "population": len(points),
            })
        # every other generation, non-surviving older variants become extinct
        all_v = db.variants_for_run(self.run_id)
        for v in all_v:
            if v["status"] == "testing":
                db.update_variant(v["id"], status="verified")
        stale = [v for v in all_v
                 if v["status"] == "verified" and not v["is_pareto"]
                 and v["generation"] < gen - 1]
        for v in stale:
            db.update_variant(v["id"], status="extinct",
                              decision_note="dominated — eliminated from the gene pool")
            self.emit("Judge", "variant_extinct", {"id": v["id"], "target": v["target"]})

    def _migrate(self, gen) -> None:
        """Exchange Pareto candidates between universes (island model)."""
        pareto_v = [v for v in db.variants_for_run(self.run_id) if v["is_pareto"]]
        by_island: dict[str, list[dict]] = {}
        for v in pareto_v:
            by_island.setdefault(v["island"], []).append(v)
        keys = list(ISLANDS.keys())
        universes = {u["key"]: u for u in db.universes_for_run(self.run_id)}
        for island, vs in by_island.items():
            if not vs:
                continue
            donor = vs[-1]
            target_island = keys[(keys.index(island) + 1) % len(keys)]
            db.update_variant(donor["id"], island=target_island)
            prev = (universes.get(target_island) or {}).get("migrants_in", 0)
            db.universe_upsert(self.run_id, target_island, migrants_in=prev + 1)
            self.emit("Judge", "migration", {
                "generation": gen, "variant": donor["id"],
                "strategy": donor["strategy"],
                "from": island, "to": target_island,
            })

    def _persist_strategies(self, repo_key, bandit_stats) -> None:
        for key, s in bandit_stats.items():
            db.upsert_strategy(repo_key, key, s.get("plays", 0), s.get("wins", 0),
                               s.get("losses", 0), s.get("reward_sum", 0.0),
                               self.run_id)
        self.emit("Strategist", "strategy_update", {
            "detail": {k: {"plays": v.get("plays", 0), "reward_sum": v.get("reward_sum", 0.0)}
                       for k, v in bandit_stats.items()},
        })

    def _finalise(self, targets, baseline, wl_calls, stopped_early) -> str:
        """Reporter: global Pareto, selection, workload simulation, report, PR."""
        all_v = db.variants_for_run(self.run_id)
        verified = [v for v in all_v if v["status"] == "verified"]
        if verified:
            points = [{"id": v["id"], "time": v["time_ms"], "memory": v["mem_kb"] or 0.0,
                       "complexity": v["complexity"] or 1.0, "ref": v}
                      for v in verified if v["time_ms"] is not None]
            front = pareto.pareto_front(points, ("time", "memory", "complexity"))
            weights = self.config.get("objectives", {})
            def util(p):
                t_w = weights.get("time", 1.0)
                m_w = weights.get("memory", 1.0)
                base = baseline.get(p["ref"]["target"], {})
                bm = base.get("median_ms", 1.0) or 1.0
                bk = base.get("peak_mem_kb", 1.0) or 1.0
                t_gain = (bm - p["time"]) / bm if bm else 0
                m_gain = (bk - p["memory"]) / bk if bk else 0
                return t_w * t_gain + m_w * m_gain - 0.1 * (p["complexity"] / 10.0)
            best = max(front, key=util) if front else None
            if best:
                db.update_variant(best["id"], selected=1)
                self.emit("Judge", "final_selection", {
                    "id": best["id"], "target": best["ref"]["target"],
                    "reason": "highest weighted utility on the global Pareto frontier",
                })

            # Oracle: predictive workload simulation on the selected candidate
            if self.config.get("objectives", {}).get("scalability", 0) > 0:
                sel = db.get_variant(best["id"])
                name = sel["target"]
                if name in wl_calls:
                    self.emit("Oracle", "phase", {"phase": "workload simulation",
                                                  "target": name})
                    base_mod = next((Path(t["module_path"]) for t in self.targets
                                     if t["name"] == name), None)
                    if base_mod is None or not base_mod.exists():
                        base_mod = Path(self.workspace) / "dataforge"
                    cand_mod = prepare_candidate_module(self.workspace, name,
                                                        sel["source"], "oracle")
                    rows = simulate_scaling(self.workspace, name, base_mod, cand_mod,
                                            wl_calls[name][0], factors=[1, 2, 4])
                    slope = scaling_slope(rows)
                    for r in rows:
                        db.insert_workload_row(self.run_id, sel["id"], name, r,
                                               scenario=f"input size x{r['factor']}")
                    db.update_variant(sel["id"], decision_note=db.j({
                        "scaling_slope": slope,
                        "note": "controlled experiment, not a production forecast"}))
                    self.emit("Oracle", "workload_result", {
                        "target": name, "rows": rows, "scaling_slope": slope,
                        "note": "controlled experiment on representative workloads"})

        # Evolution Time Machine + memory + reports + patch + PR proposal
        fresh_run = db.get_run(self.run_id) or self.run_row
        report_md, report_json = build_report(self.run_id, fresh_run, self.config,
                                              stopped_early)
        db.update_run(self.run_id, report_md=report_md, report_json=db.j(report_json))
        proposal = build_pr_proposal(self.run_id)
        if proposal:
            patch_path = PATCHES_DIR / f"run_{self.run_id}.patch"
            patch_path.write_text(proposal["patch"], encoding="utf-8")
            db.save_pull_request(self.run_id, proposal, str(patch_path))
            self.emit("Reporter", "pr_proposal_ready", {
                "files_changed": len(proposal["files_changed"]),
                "patch": str(patch_path)})

        if stopped_early:
            return "incomplete"
        verified_n = len(verified)
        selected = [v for v in db.variants_for_run(self.run_id) if v["selected"]]
        if verified_n == 0:
            return "no_valid_improvement"
        if not selected:
            return "no_valid_improvement"
        return "improvement_verified"


# ---------------------------------------------------------------- registries


def _statistically_better(base_samples, cand_samples):
    from backend.evolve.benchmarking import statistically_better
    return statistically_better(base_samples, cand_samples)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--run-id", required=True)
    args = parser.parse_args()
    db.init_db()
    finished = threading.Event()
    def heartbeat_loop():
        while not finished.wait(5):
            try:
                run = db.get_run(args.run_id)
                if not run or run["status"] not in ("running", "paused", "stopping"):
                    return
                db.update_run(args.run_id, heartbeat_at=now(), worker_pid=SUPERVISOR_PID)
            except Exception:
                continue
    thread = threading.Thread(target=heartbeat_loop, daemon=True)
    thread.start()
    try:
        Worker(args.run_id).run()
    finally:
        finished.set()
        thread.join(timeout=2)


if __name__ == "__main__":
    main()
