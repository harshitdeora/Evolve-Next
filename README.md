# EVOLVE — Autonomous Software Evolution Engine

**Code is no longer static. It evolves.**
**Your software evolves while you sleep.**

EVOLVE is an autonomous multi-agent software engineering platform inspired by biological
evolution, built for the **Night Shift Hackathon 2026**. It discovers inefficient code,
breeds populations of competing implementations, combines beneficial changes through
genetic crossover, eliminates incorrect code with adversarial AI, benchmarks survivors and
selects through multi-objective evolutionary algorithms — then hands you a morning
intelligence report and an authorised draft pull request.

**Discover. Mutate. Compete. Verify. Learn. Evolve.**

---

## What it actually does (all evidence-backed)

| Capability | How it is genuinely implemented in this repository |
| --- | --- |
| Autonomous bottleneck discovery | `cProfile` runtime profiling of a representative workload + AST complexity analysis + strategy-matchability ranking (`backend/evolve/discovery.py`) |
| Genetic mutation | 18 AST-level transformation strategies (`backend/evolve/strategies.py`), including deliberately risky ones that produce plausible-but-wrong code (the adversarial system's job is to catch them) |
| Genetic crossover | Compatible patch-set composition: strategy B applied on top of parent A's transformed source; conflicts detected and recorded (`backend/evolve/mutator.py`) |
| Adversarial verification | Differential testing on edge/fuzz cases, Hypothesis property-based testing, immune-memory replay, and the repository's full pytest regression suite — inside a resource-limited sandbox (`backend/evolve/verification.py`, `sandbox.py`) |
| Artificial immune system | Counterexamples persisted per run and across runs; replayed against every new candidate (`counterexamples` table + `_record_rejection`) |
| Formal verification | Z3 symbolic execution over a documented pure int→int subset; SAT = counterexample, UNSAT = equivalence within the domain, loops/calls = `unsupported` (never faked) |
| Multi-objective optimisation | NSGA-II fast non-dominated sort + crowding distance over time / memory / complexity (`backend/evolve/pareto.py`) |
| Parallel universes | Five island populations (performance, memory, reliability, maintainability, scalability) with migration every 2 generations |
| Self-evolving strategy | UCB1 multi-armed bandit over mutation strategies; rewards come only from verified, benchmarked improvements; statistics persist across night shifts (`backend/evolve/bandit.py`) |
| Predictive workloads | Baseline-vs-candidate benchmarks at ×1/×2/×4 input scales with log-log scaling slopes (`backend/evolve/workloads.py`) |
| Long-term memory | Four SQLite categories: evolutionary (variants), immune (counterexamples), strategy (bandit stats), checkpoint (durable state) |
| Crash recovery | Worker subprocess with heartbeats; orchestrator watchdog detects death/heartbeat-staleness and respawns from durable checkpoints; workspace sources reconciled against a pristine snapshot (SIGKILL-tested — see `scripts/test_durability.py`) |
| Real-time UI | Server-Sent Events from the run database; the browser never controls run lifecycle |

## Quick start

```bash
# 1. install frontend dependencies
npm install
pip3 install fastapi "uvicorn[standard]" z3-solver hypothesis pytest

# 2. start the API (terminal 1)
python3 -m backend.evolve.api --port 8000

# 3. start the web app (terminal 2)
npm run dev          # http://localhost:3000

# 4. in the UI: Start a Night Shift → enter demo:dataforge → configure → Start Evolution
```

The bundled authorised demo repository `demo-repositories/dataforge` contains 13 real
bottlenecks (quadratic dedup, exponential recursion, O(n²) two-sum, list-shift windows,
copy-heavy accumulation, …) locked down by 58 behavioural tests. Entering
`demo:dataforge` in the connect page needs no network access.

## Repository layout

```
src/app/(app)/...      16 frontend pages (Command Center, Evolution Lab, Universes,
                       Immune System, Formal Verification, Pareto Explorer, Strategy
                       Analytics, Workload Analysis, Memory, Report, PR, History,
                       Settings, Connect, Configure) + landing page
src/components/        UI kit, DNA logo, evolution graph (React Flow), charts (Recharts)
backend/evolve/        API, orchestrator, durable worker, discovery, strategies,
                       mutator, verification (differential/property/Z3), sandbox,
                       benchmarking, pareto (NSGA-II), bandit (UCB1), workloads,
                       reporting, integrations, SQLite schema
demo-repositories/     dataforge — the authorised demo repository with real bottlenecks
scripts/               engine smoke tests + durability (crash-recovery) test
deploy/                Dockerfile, docker-compose, deployment guide
docs/                  architecture, plan, decisions, hackathon submission notes
```

## Honesty policy

- Every metric in the UI and the morning report is read from persisted execution evidence.
- Wrong code is rejected with stored counterexamples; if no improvement is found the
  outcome says `no_valid_improvement`.
- Integrations (Tirion, Future AGI Omega, SonarQube Cloud, GitHub token) report their
  **actual** availability on the Settings page. Without credentials the deterministic AST
  strategy library performs generation and no quality-gate status is ever displayed.
- Formal verification covers only the documented modeled subset; broader assurance comes
  from differential/property/regression testing.

## License

MIT — see [LICENSE](LICENSE).

## Local execution status

On Windows, start Docker Desktop and run `./scripts/start-local.ps1`, then open http://localhost:3002. The bundled `demo:dataforge` workflow is available. Repository metadata can be inspected, but execution of external repositories is disabled until the worker has a separate sandbox. The worker can import workload files and run tests, and subprocess resource limits do not isolate filesystem or network access. Do not expose the local services to a network.

The current project uses its Python process supervisor. Future AGI Omega is not wired into this version. GitHub credentials are optional for metadata and are read from the backend environment. Never commit credentials. Six-hour execution, recovery, and universal repository capabilities have not been verified in this checkout.
