# ARCHITECTURE

EVOLVE is a two-process evolution system with a browser-independent lifecycle.

```
┌──────────────────────────────────────────────────────────────────────────┐
│  Browser (Next.js 16, port 3000)                                         │
│  16 pages · React Flow lineage graph · Recharts · SSE event stream       │
└───────────────▲──────────────────────────────▲───────────────────────────┘
                │ same-origin /api/* (Next rewrites)│
┌───────────────┴──────────────────────────────┴───────────────────────────┐
│  FastAPI orchestrator (port 8000)                                        │
│  REST + SSE · run CRUD · control flags · watchdog thread                 │
└───────────────┬──────────────────────────────▲───────────────────────────┘
                │ spawns/monitors               │ reads/writes
┌───────────────▼──────────────────────────────┴───────────────────────────┐
│  SQLite (WAL) — the durable backbone                                     │
│  runs · events · targets · variants · verification · counterexamples ·   │
│  universes · strategies · workload_results · checkpoints · pull_requests │
└───────────────▲──────────────────────────────────────────────────────────┘
                │ checkpoint + evidence
┌───────────────┴──────────────────────────────────────────────────────────┐
│  Worker subprocess per run (python3 -m backend.evolve.worker --run-id)   │
│  13 logical agents over one process + sandbox subprocess pool            │
│  Scout Architect Mutator Breeder Guardian Adversary Mathematician        │
│  BenchmarkEngineer Oracle Judge Historian Strategist Reporter            │
└───────────────┬──────────────────────────────────────────────────────────┘
                │ one fresh subprocess per execution (rlimits)
┌───────────────▼──────────────────────────────────────────────────────────┐
│  Sandbox harness: bench / check / differential / property modes          │
│  RLIMIT_CPU · RLIMIT_AS · RLIMIT_NPROC · minimal env · wall timeout      │
└──────────────────────────────────────────────────────────────────────────┘
```

## Evolutionary loop (worker)

1. **Discovery (Scout)** — profile `workload.py` with cProfile; AST complexity; match the
   18-strategy transform library; rank targets by impact × potential × (1 − risk).
2. **Baseline (BenchmarkEngineer)** — warmups + N repetitions per target, median +
   dispersion + tracemalloc peak, raw samples persisted.
3. **Memory retrieval (Historian)** — strategy stats and immune counterexamples from
   prior shifts for the same repository; counterexamples are replayed later.
4. **Per generation (5 islands)** —
   - Strategist picks a strategy per island via UCB1 (explores every arm once; exploits
     verified rewards thereafter),
   - Mutator applies the AST transform (fingerprint dedupe; interrupted candidates are
     re-verified after recovery),
   - Breeder composes compatible verified parents (strategy B on parent A's output);
     conflicts recorded,
   - Guardian + Adversary: differential edge/fuzz cases → Hypothesis properties →
     immune replay → full pytest regression (module swap restored from pristine copy),
   - Mathematician: Z3 candidate-vs-original and candidate-vs-verified-sibling checks,
   - BenchmarkEngineer benchmarks survivors with the identical protocol as baseline,
   - Judge: NSGA-II front per island, migration ring every 2 generations,
   - everything persisted; durable checkpoint per generation; SSE events streamed.

## Durability model

- All state in SQLite WAL — the API process and worker share it across processes.
- Worker heartbeats every 3 s; watchdog (in the API process) respawns workers that die
  or go stale (45 s), restoring the latest checkpoint. Pending candidates from an
  interrupted generation are re-verified, not duplicated.
- Module-swap regression testing is crash-safe: a pristine copy of the workspace is
  created at first run and reconciled on every worker start (a SIGKILL mid-swap cannot
  corrupt the gene pool).
- Pause/stop are control flags polled between phases; stop finalises partial evidence
  and the report honestly marks the outcome `incomplete`.
- Report and PR-proposal generation are idempotent (guarded by existing rows).

## Security model

- Repository code and generated candidates are untrusted: executed in fresh subprocesses
  with CPU/memory/process limits, minimal environment, no secrets, wall-clock timeouts.
- The workspace is a per-run immutable snapshot; the original repository is never
  modified. Reference tests are protected — candidates are built from function-level
  transforms only.
- No Docker socket, tokens or host secrets reach the harness. Production deployments
  should run the sandbox layer inside containers (see deploy/).
- Draft PRs are created only by explicit user action with a configured GITHUB_TOKEN and
  are never merged.

## Frontend

- Next.js 16 App Router, React 19, Tailwind v4 tokens (midnight/lab/evolution/
  intelligence/verification/immune), React Flow for the lineage graph, Recharts for
  analytics, SSE (`/api/runs/:id/events`) with automatic polling fallback.
- All data through the typed client (`src/lib/api.ts`); every page handles
  loading / error / empty states; no simulated metrics anywhere.
