# EVOLVE Frontend Contract (for page implementation)

All pages live under `src/app/(app)/<page>/page.tsx` and are `"use client"` components.
The shell layout (sidebar + top bar) is `src/app/(app)/layout.tsx` — pages render inside it.

## Design system (Tailwind v4 tokens in globals.css)

- bg: `bg-midnight` (#080F18), surfaces: `bg-lab` (#111C2A), raised: `bg-lab-2` (#16233A)
- borders: `border-line` (#1E2D42)
- accents: `text-evolution` (#10B981 green = verified/success), `text-intelligence` (#8B5CF6 purple = pending),
  `text-verification` (#3B82F6 blue = info/testing), `text-immune` (#EF4444 red = rejected/error),
  `text-muted` (#94A3B8 secondary text), `text-slate-600/700` for faint labels
- subtle grid page background is already applied by layout via `.bg-grid`
- font-mono for all numbers/ids/code; text sizes are small (12–15px), dense professional lab aesthetic
- NO gradients except the budget progress bar; no decorative filler; every control functional

## Shared components (`@/components/ui/kit.tsx`)

`Card, CardTitle, PageHeader, StatCard, Badge, statusBadgeColor, Button, Select, Input, Toggle,
Tabs, EmptyState, ErrorState, Skeleton, Table, Mono, DiffView`

- `Badge color={statusBadgeColor(status)}` for any status
- `Table head={[...]}` wraps `<tr>` rows you render
- `DiffView diff={...}` renders unified diffs colorized
- Icons: `lucide-react` (size 14–17, strokeWidth 1.8)

## Data hooks (`@/lib/runs.ts`)

- `useActiveRun()` → `{ activeId, setActive, runs, loading, refresh }` — the globally selected run (localStorage-backed, auto-fallback to latest run)
- `useRun(id, pollMs)` → `{ run, refresh }` — polled RunDetail
- `useRunEvents(id)` → `{ events, connected, lastId }` — live SSE agent events (auto fallback to polling)
- Always handle `activeId == null` with `EmptyState` + Link to `/connect`.

## API client (`@/lib/api.ts`) — `api.*` plus formatters `fmtMs, fmtKb, fmtSpeedup, timeAgo, statusColor`

Endpoints (all return typed data; errors throw `Error` with `.message`):
- `api.getRun(id)`, `api.listRuns()`, `api.control(id, action)`, `api.analyzeRepo(url)`, `api.createRun(repoUrl, branch, config)`
- `api.graph(id)` → `{ nodes: GraphNode[], edges: GraphEdge[] }` — nodes include `"baseline"` node with id `"baseline"`, `parents` only on mutation/crossover nodes
- `api.candidates(id)` → `CandidateSummary[]`; `api.candidate(id, cid)` → `CandidateDetail` (includes `diff`, `source`, `verification[]`, `counterexamples[]`, `ancestry[]`, `parents[]`, `samples`, `quality`)
- `api.pareto(id)` → `{ points: ParetoPoint[] }` — includes per-target baseline points (`is_baseline`) and candidates; `is_pareto` flags frontier membership; `selected` the final pick
- `api.immune(id)` → `ImmuneData` (counterexamples with input/expected/actual, rejected_variants, categories, remembered_failures from prior runs, replays)
- `api.verification(id)` → `VerificationData` (`formal[]` = z3 rows with result sat/unsat/unknown/unsupported, `modeled_domain`)
- `api.universes(id)` → `Universe[]` (5 islands: performance/memory/reliability/maintainability/scalability)
- `api.strategies(id)` → `StrategyStat[]` (plays/wins/losses/reward_sum/avg_reward, sorted by reward)
- `api.workloads(id)` → `{ experiments: WorkloadExperiment[], note }` — sizes: factor, base_ms, cand_ms, base_mem_kb, cand_mem_kb
- `api.memory(repo?)` → `MemoryData` (runs[], strategy_memory, immune_memory, timeline)
- `api.report(id)` → `ReportData` ({status, outcome, markdown}); export URLs: `api.reportExportUrl(id, "md"|"json")` — download via `<a href>` links
- `api.prProposal(id)` → `PRProposal` (files_changed with diffs, title, body, token_available, pr_created); `api.prCreate(id)` → throws 409 with helpful message when no token; `api.patchUrl(id)` → download link
- `api.integrations()` → `IntegrationStatus[]` (name, role, status ok|degraded|unavailable|not_configured, detail, required_for)

## Charts (`@/components/charts/`)

- `FitnessChart` exists. For new charts use `recharts` directly with `dynamic(() => import(...), {ssr:false})` if needed.
  Chart style: `CartesianGrid stroke="#1e2d42" strokeDasharray="3 6"`, axis `tick={{fill:"#94a3b8", fontSize:11}} stroke="#1e2d42"`,
  Tooltip contentStyle `{background:"#111c2a", border:"1px solid #1e2d42", borderRadius:8, fontSize:12}`.
  Colors: evolution #10b981, verification #3b82f6, intelligence #8b5cf6, immune #ef4444, amber #f59e0b, slate #64748b.

## Run selector pattern

Each page that needs a run: `const { activeId, runs, setActive } = useActiveRun();`
Render a run `Select` in the page header when there are runs:
`options={runs.map(r => ({ value: r.run_id, label: `${r.repo_name} · ${r.run_id.slice(0,10)} · ${r.status}` }))}`.
If no runs: `EmptyState` with a Button linking to `/connect`.

## Status semantics

Run status: created → running (phase: discovery/baseline/evolution/reporting) → paused/stopping → completed/failed/stopped; "recovering" after crash.
Variant status: pending → testing → verified / rejected; verified → extinct (dominated) or stays verified; `is_pareto` flag; `selected` final winner.
Verification result values: pass, fail, sat, unsat, unknown, unsupported, timeout.
