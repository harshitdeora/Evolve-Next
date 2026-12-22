# IMPLEMENTATION PLAN (as executed)

Phase 1 — Foundation: DONE
- Environment verified (Node 24, Python 3.12); SQLite WAL schema with 12 evidence tables,
  indexes and foreign keys (`backend/evolve/db.py`); typed API contracts (`schemas.py`).
- Sponsor integration probes implemented honestly (`integrations.py`).

Phase 2 — Core backend: DONE
- Repository connection (GitHub REST API + bundled `demo:dataforge`, immutable snapshots
  with content fingerprints — `repo_analysis.py`).
- Discovery: cProfile + AST ranking (`discovery.py`).
- Mutation: 18 AST strategies incl. risky ones (`strategies.py`); module splicing and
  unified diffs (`mutator.py`).
- Benchmarking: warmups + repetitions + median + tracemalloc, raw samples persisted
  (`benchmarking.py`, `sandbox.py`).

Phase 3 — Verification: DONE
- Differential testing, Hypothesis property testing, seeded fuzzing, immune replay,
  full repository regression via crash-safe module swap (`verification.py`, `worker.py`).
- Z3 equivalence modeling over the documented int subset (`verification.Z3Modeler`) —
  verified UNSAT for correct rewrites and SAT with counterexample for an off-by-one mutant.

Phase 4 — Evolutionary intelligence: DONE
- NSGA-II non-dominated sort + crowding distance (`pareto.py`); 5-island model with
  migration (`worker._migrate`); UCB1 bandit with persistent rewards (`bandit.py`);
  4-category persistent memory; workload simulation with scaling slopes (`workloads.py`).

Phase 5 — Orchestration: DONE
- Durable worker subprocess with heartbeats, checkpoints, idempotent recovery; watchdog
  in the API process; SSE streaming from the event table; pause/resume/stop/crash-test.

Phase 6 — Frontend: DONE
- Landing page with animated evolutionary lineage; 16 app pages wired to the real API;
  React Flow evolution time machine; Recharts analytics; dark laboratory design system.

Phase 7 — Reliability & deployment: DONE
- SIGKILL crash-recovery proven by `scripts/test_durability.py` (pause → resume → kill →
  watchdog recovery → completion with verified improvements).
- Dockerfiles + compose + deployment guide (`deploy/`); GitHub Actions SonarQube workflow;
  .env.example; sonar-project.properties.

Phase 8 — Final verification: DONE (in-sandbox scope)
- End-to-end engine tests: `scripts/smoke_engine.py`, `scripts/test_durability.py`.
- Two genuine quick runs executed through the public API; second run reuses first run's
  memory. Long-duration runs reuse the identical code path (duration_minutes is the only
  difference) — a real six-hour run requires a machine that stays awake; deploy/ covers
  the remote-server path.

## Known gaps (disclosed, not hidden)

- Tirion and Future AGI Omega adapters are status-probed, not runtime-wired: without
  credentials/package, generation uses the deterministic AST strategy library and
  orchestration uses EVOLVE's own durable process supervisor. The Settings page shows
  the real probe results.
- SonarQube Cloud quality gate is wired for GitHub Actions; inside this local sandbox no
  gate status is claimed (local static proxy only).
- Docker containerisation of the sandbox layer is provided for deployment but the local
  harness runs subprocess rlimits (no Docker daemon inside this sandbox).
- Draft PR creation requires a GITHUB_TOKEN with repo scope; otherwise a patch export is
  provided (implemented and surfaced in the UI).
