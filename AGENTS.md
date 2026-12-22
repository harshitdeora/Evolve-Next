# AGENTS.md — EVOLVE agent architecture

EVOLVE's runtime coordinates **13 logical agents**. They share one durable worker
process and a sandbox subprocess pool (no thirteen servers); each role has typed
inputs/outputs persisted as evidence in SQLite. AI reasoning is separated from
deterministic execution: generation strategies are deterministic AST transforms by
default, with adapters for Tirion (LLM generation) and Future AGI Omega (framework
orchestration) that report their real availability instead of being faked.

| Agent | Role | Where | Key evidence produced |
| --- | --- | --- | --- |
| Scout | Discover bottlenecks | `discovery.py` | ranked targets with profiled impact, complexity, risk |
| Architect | Plan experiments, budgets, generations | `worker.py` loop | generation/budget events |
| Mutator | Generate alternative implementations | `strategies.py`, `mutator.py` | variant rows with diffs + fingerprints |
| Breeder | Genetic crossover | `mutator.crossover` | offspring with two parents; conflict events |
| Guardian | Regression + differential validation | `verification.py` | differential/property/regression rows |
| Adversary | Counterexample hunting, immune replay | `verification.py` | counterexamples stored for reuse |
| Mathematician | Z3 equivalence modelling | `verification.Z3Modeler` | unsat/sat/unknown/unsupported evidence |
| Benchmark Engineer | Reproducible benchmarks | `benchmarking.py`, `sandbox.py` | median/samples/peak memory |
| Oracle | Future workload simulation | `workloads.py` | scaling rows + slopes (controlled experiments) |
| Judge | Eligibility, Pareto selection, migration | `pareto.py`, `worker._select` | fronts, extinct variants, final selection |
| Historian | Persistent knowledge | `db.py` memory tables | cross-run retrieval events |
| Strategist | UCB1 allocation over strategies | `bandit.py` | play/win/reward statistics |
| Reporter | Morning report + PR proposal | `reporting.py` | markdown/JSON report, patch, PR draft |

## Non-negotiable policy (agents cannot change it)

1. Reference tests and correctness policies are protected from candidate-generation
   agents. No candidate may improve fitness by deleting tests or weakening assertions.
2. Rejected implementations never become eligible crossover parents.
3. Rewards come only from verified, benchmarked outcomes.
4. The Strategist may allocate strategies; it can never modify correctness,
   authorisation or security controls.
5. Nothing merges automatically; PR creation requires explicit authorisation.

## External tool adapters (honest status, not simulation)

- **Tirion** (primary coding agent): `integrations.tirion_status`. When
  `EVOLVE_TIRION_URL`/`EVOLVE_TIRION_CMD` is configured, the Mutator may request
  LLM-generated mutations through it; otherwise the deterministic library is used and
  the UI says so.
- **Future AGI Omega** (runtime orchestration): `integrations.omega_status`. The
  package is probed at runtime; without it, EVOLVE's own orchestrator provides durable
  process supervision, typed hand-offs and persistence. Wiring the real SDK requires
  the package + model-provider credentials.
- **SonarQube Cloud** (org `harshitdeora`, project `harshitdeora_Evolve`, Vortex
  unavailable): integrated via supported APIs/GitHub Actions (see
  `.github/workflows/sonar.yml`); the local run applies a local static proxy and never
  displays a quality-gate pass that was not actually evaluated.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
