# PROGRESS — development continuity log

## Omega and restricted repository lab (2026-12-22)

- Added an Omega SDK tool workflow which launches the existing Python worker without requiring model credentials. This is deterministic orchestration, not a team of model-driven agents. The worker's own SQLite checkpoints remain the recovery authority. Omega warns that unfinished tool calls may be replayed.
- The bundled demo was run through the browser on the new local launcher. Run `run_d2f860f68c4c` completed with four candidates. The event log records an Omega-launched worker. In a separate test, killing the supervisor was followed by watchdog recovery from checkpoint 3 and completion. An earlier attempt needed manual recovery because the watchdog lost its child process handle. That bug was fixed before the successful repeat.
- Imported the earlier restricted repository lab. A browser run against `sindresorhus/slugify` completed after a missing Python import was fixed. The selected JS spacing patch went from 9,037 to 8,843 bytes, and the downloaded patch applied to the pinned file. This is not an application runtime benchmark. The source compactor, fixed Python templates and lossless gzip each have limited input contracts. The broad demo worker still cannot safely execute arbitrary repositories.
- Corrected the event polling endpoint to return available NDJSON immediately. The local launcher starts both sites. The repository worker was killed and automatically restarted, retaining the run history. The main and lab frontend builds, 22 lab orchestrator tests, repository-input tests and event polling tests passed locally.
- The new SonarCloud project `harshitdeora_Evolve-Next` and its token are unconfigured. The workflow now references that project and requires its quality gate rather than scanning the previous Evolve project. Tirion use, private-repository access, a six-hour unattended run, exhaustive UI tests and hackathon eligibility remain unverified. The local system is single-user and not a hosted service.
- GitHub Actions passed the frontend job, but its backend smoke test initially failed on a hard-coded development-machine path. That path was corrected and the smoke test was rerun successfully in an isolated Docker container. Its database now lives in a temporary directory instead of deleting existing local run history. The Sonar scanner reported that it was not authorized or the organization could not be found.

## Status: core engine + complete frontend implemented and tested in-sandbox

### Completed functionality (verified by execution, not just source existence)

- Repository connection: demo + public GitHub, immutable snapshots, branch/commit metadata,
  honest access reporting.
- Evolution engine: discovery (cProfile + AST), 18 mutation strategies, genetic crossover
  with conflict detection, adversarial verification (differential + Hypothesis + immune
  replay + full pytest), Z3 formal verification, NSGA-II Pareto, 5 islands with migration,
  UCB1 strategy allocation with persisted rewards, workload simulation with scaling slopes.
- Durability: heartbeats, per-generation checkpoints, watchdog recovery (SIGKILL-proven),
  pause/resume/stop, idempotent pending-candidate resume, pristine workspace
  reconciliation, duplicate/report/PR guards.
- API: all endpoints live (runs, control, SSE events, graph, candidates, pareto, immune,
  verification, universes, strategies, workloads, memory, report + export, PR proposal +
  create + patch, integrations, health).
- Frontend: landing + 16 pages, all functional against the real API; dark laboratory
  design system; React Flow lineage graph; Recharts analytics; SSE live activity.
- Reporting: morning intelligence report (markdown + JSON export + print), patch export,
  draft PR proposal with authorization ladder.
- Tests: `scripts/smoke_engine.py` (full pipeline), `scripts/test_durability.py`
  (pause/resume/SIGKILL recovery), demo repository pytest suite (58 tests).

### Actual test results recorded during development

- **Genuine bug found by the engine itself**: the demo baseline `string_concat`
  (prepend accumulation + whole-string reverse) violated its own documented contract
  on multi-char parts — `s[::-1]` char-reverses every segment. The pytest suite missed
  it (single-char-style test data), fuzzing missed it, and the differential harness
  caught it with the exact input evidence. The baseline was corrected to a genuinely
  quadratic-but-correct pattern (`"".join((s, p))` per step). This is the system doing
  precisely what the specification demands: executable evidence over claims.

- Demo repo contract suite: 58 passed.
- Engine smoke: run completes with `improvement_verified`; counterexamples captured
  (canonical `[5,2,5,1] → [5,2,1]` order violation; sort-first two-sum wrong indices;
  closed-form negative-domain bug caught by regression tests but missed by fuzzing).
- Z3: UNSAT for clamp/div-round-up rewrites; SAT counterexample n=1 for the off-by-one
  closed form; honest `unsupported` for loops/recursion.
- Durability test: PASS — crash_simulated → worker_recovering → recovery → completed with
  verified improvements across 14 generations.
- Final demonstration pair (fresh database, both via the public API):
  - Night 1 (`run_82535e6c8be7`): `improvement_verified` — 18 variants, 15 benchmarks,
    3 counterexamples, 1 crossover, 8 generations, no errors.
  - Night 2 (`run_96b7c5bd8fb9`): `improvement_verified` — 15 variants, 11 benchmarks,
    4 counterexamples incl. the canonical `[5,2,5,1] -> [5,2,1]` differential catch,
    3 remembered failures retrieved from Night 1 (immune memory reuse), 1 crossover.
  - Cross-shift strategy memory confirmed (12 strategies tracked with persistent rewards).

### Pending / external blockers

- Six-hour unattended run: the identical code path is exercised by the quick preset;
  running it for 6 hours requires an always-on machine (deploy/ provides the remote
  deployment path). No artificial timestamps are ever presented as a long run.
- Tirion / Omega: require credentials/package — adapters report real status.
- SonarQube quality gate: wired via GitHub Actions; local sandbox cannot submit analysis.
- Draft PR: requires GITHUB_TOKEN; patch export implemented as the fallback.

### Resume notes

- Backend entry: `python3 -m backend.evolve.api --port 8000`; frontend: `npm run dev`.
- All engine state in `backend/data/evolve.db`; workspaces under `backend/data/workspaces`.
- After changing backend code, restart the API process; the worker imports at spawn time.
- Frontend contract for pages: `docs/FRONTEND_CONTRACT.md`.

## Local verification follow-up

The new checkout was tested on Windows with a Linux Docker backend. A bundled dataforge run completed in 21 seconds with five reported verified candidates. It ran five despite the requested four-candidate limit, which has since been fixed. The report incorrectly implied that property and formal checks applied to the selected candidate. The wording now refers to recorded evidence. The original subprocess design does not isolate external repositories. The API now blocks their execution until proper worker isolation is implemented. GitHub URL validation and archive bounds were added, and the snapshot resolves a commit before download. Omega remains unintegrated. Private repository analysis and the candidate-limit fix have unit-level or code checks only, not a complete private-repository run.
