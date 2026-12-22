# DECISIONS — key engineering decisions and their rationale

1. **Deterministic AST mutation strategies as the default generator.**
   Without Tirion credentials, an LLM cannot be invoked. Rather than faking AI
   generation, the Mutator uses a library of 18 AST-level transformations — including
   deliberately risky ones (`sorted(set())` dedup, sort-first two-sum, off-by-one closed
   form) — because real optimizers produce wrong code and EVOLVE's core value is
   catching it with executable evidence. Tirion plugs into the same Mutator interface
   when configured.

2. **SQLite (WAL) as the backbone and the message bus.**
   One file shared by the API process and worker subprocesses gives durable state,
   crash-safe checkpoints, and an event log that SSE tails — no separate broker to
   operate, restart-safe by construction.

3. **Worker per run as a separate OS process.**
   The browser never influences run lifecycle. SIGKILL-testing is meaningful because
   killing the worker is exactly what happens in production crashes; the watchdog
   respawns and the loop resumes from the last checkpoint.

4. **Pristine workspace reconciliation.**
   Regression testing swaps the target module file. A crash mid-swap would otherwise
   corrupt all future generations; the worker keeps a pristine copy and reconciles on
   every start (idempotent recovery).

5. **Risky strategies participate in the gene pool on purpose.**
   They are real transformations with real failure modes; differential testing catches
   `sorted(set())` order violations on the spec's canonical input `[5,2,5,1]`, pytest
   catches the closed-form domain bug at `sum_to_n(-3)` even though differential fuzzing
   missed it — defence-in-depth demonstrated by the system itself.

6. **NSGA-II implemented directly (no pymoo).**
   ~120 lines of non-dominated sort + crowding distance, fully tested against the demo
   objectives; fewer dependencies, same guarantees, and the code is auditable.

7. **Z3 over a documented narrow subset.**
   Pure int→int functions, bounded integers, positive divisors; loops/calls reported as
   `unsupported`. This makes every formal claim defensible and every SAT result a real
   counterexample — never a fake "proven correct".

8. **Honest integration status.**
   SonarQube/Tirion/Omega/GitHub probes return their actual availability; the UI never
   shows an aspirational status or a quality-gate pass that did not happen.

9. **SSE with polling fallback.**
   Events persist in SQLite so a reconnecting browser replays from its last event id;
   refreshing or closing the tab never affects the run.

10. **Demo-first repository connection.**
    `demo:dataforge` gives judges a zero-setup authorized repository with real
    bottlenecks and a strict behavioral contract; public GitHub repos work through the
    REST API with immutable zip snapshots.
