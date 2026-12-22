// Shared API types — must mirror backend/evolve/schemas.py and api.py payloads.

export interface RepoAnalysis {
  ok: boolean;
  url: string;
  name?: string;
  description?: string;
  language?: string;
  default_branch?: string;
  branches?: string[];
  latest_commit?: { sha: string | null; message: string; date: string | null };
  capabilities?: { python?: boolean; pytest?: boolean; workload?: boolean };
  source: "demo" | "github";
  access: "demo" | "public" | "private" | "private-unsupported";
  demo_key?: string | null;
  error?: { code: string; message: string };
}

export interface RunConfig {
  preset: "quick" | "overnight" | "custom";
  duration_minutes: number;
  population_size: number;
  workers: number;
  max_generations: number;
  max_candidates: number;
  cpu_budget_minutes: number;
  mem_budget_mb: number;
  ai_budget_tokens: number;
  experiment_timeout_s: number;
  targets: string;
  objectives: Record<string, number>;
  require_formal_verification: boolean;
  reuse_memory: boolean;
  draft_pr: boolean;
}

export interface RunSummary {
  run_id: string;
  repo_name: string;
  repo_url: string;
  branch: string;
  status: string;
  phase: string;
  outcome: string | null;
  generation: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  preset?: string;
  variants_verified: number;
  variants_rejected: number;
}

export interface RunDetail {
  run_id: string;
  repo_name: string;
  repo_url: string;
  branch: string;
  commit_sha: string | null;
  status: string;
  phase: string;
  outcome: string | null;
  generation: number;
  config: RunConfig;
  counters: Record<string, number>;
  baseline: Record<string, { median_ms: number; peak_mem_kb: number; samples_ms: number[] }>;
  heartbeat_at: string | null;
  worker_pid: number | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
  has_report: boolean;
  has_pr: boolean;
}

export interface AgentEvent {
  id: number;
  ts: string;
  agent: string;
  type: string;
  payload: Record<string, unknown>;
}

export interface GraphNode {
  id: string;
  generation: number;
  target: string;
  strategy: string;
  strategy_kind: string;
  status: string;
  island: string | null;
  is_pareto: boolean;
  selected: boolean;
  time_ms: number | null;
  mem_kb: number | null;
  parents?: string[];
  reject_reason?: string | null;
}

export interface GraphEdge {
  from: string;
  to: string;
  type: "mutation" | "crossover";
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface CandidateSummary {
  id: string;
  target: string;
  generation: number;
  strategy: string;
  strategy_kind: string;
  island: string;
  status: string;
  reject_reason: string | null;
  parents: string[];
  time_ms: number | null;
  mem_kb: number | null;
  complexity: number | null;
  is_pareto: boolean;
  selected: boolean;
}

export interface CandidateDetail extends Omit<CandidateSummary, 'parents'> {
  diff: string;
  source: string;
  decision_note: Record<string, unknown> | null;
  samples: Record<string, unknown> | null;
  quality: Record<string, unknown> | null;
  ancestry: { gen: number; id: string; label: string; island?: string }[];
  parents: { id: string; strategy: string; generation: number; island: string; status: string }[];
  verification: { kind: string; result: string; detail: string | null; counterexample: Record<string, unknown> | null }[];
  counterexamples: { input: Record<string, unknown>; expected: unknown; actual: unknown; property: string; source: string }[];
}

export interface ParetoPoint {
  id: string;
  label: string;
  target: string;
  generation: number;
  time_ms: number | null;
  mem_kb: number | null;
  complexity: number;
  is_baseline: boolean;
  dominated: boolean;
  is_pareto: boolean;
  selected: boolean;
  island: string | null;
  status: string;
}

export interface ImmuneData {
  tested_variants: number;
  rejected_variants: { id: string; target: string; strategy: string; generation: number; reject_reason: string | null; island: string }[];
  counterexamples: {
    id: number;
    variant_id: string | null;
    target: string;
    input: { args?: unknown[]; kwargs?: Record<string, unknown>; counterexample?: Record<string, number> };
    expected: unknown;
    actual: unknown;
    property: string;
    source: string;
  }[];
  categories: Record<string, number>;
  regression_failures: { variant_id: string; detail: string | null }[];
  remembered_failures: { id: number; target: string; source: string; property: string; input: Record<string, unknown>; from_run: string }[];
  replays: { variant_id: string; result: string; detail: string | null }[];
}

export interface VerificationData {
  results: { id: number; variant_id: string; kind: string; result: string; detail: string | null; counterexample: Record<string, unknown> | null }[];
  formal: { variant_id: string; kind: string; result: string; detail: string | null; counterexample: Record<string, unknown> | null }[];
  summary: Record<string, number>;
  modeled_domain: { input: string; constructs: string; not_supported: string };
}

export interface Universe {
  key: string;
  focus: string;
  generation: number;
  population_size: number;
  verified: number;
  best: { id: string; strategy: string; time_ms: number; mem_kb: number } | null;
  migrants_in: number;
  crossovers: number;
  status: string;
}

export interface StrategyStat {
  strategy: string;
  plays: number;
  wins: number;
  losses: number;
  reward_sum: number;
  avg_reward: number;
  last_run_id: string | null;
}

export interface WorkloadExperiment {
  target: string;
  variant_id: string;
  sizes: { factor: number; base_ms: number | null; cand_ms: number | null; base_mem_kb: number | null; cand_mem_kb: number | null; scenario: string }[];
}

export interface MemoryData {
  repo_key: string;
  runs: { run_id: string; repo: string; status: string; outcome: string | null; generation: number; created_at: string; finished_at: string | null; verified: number; rejected: number }[];
  strategy_memory: { strategy: string; plays: number; wins: number; losses: number; reward_sum: number }[];
  immune_memory: { id: number; target: string; source: string; property: string; repo: string; input: Record<string, unknown> }[];
  timeline: { run_id: string; created_at: string; outcome: string | null; repo: string; memory_used: boolean }[];
}

export interface IntegrationStatus {
  name: string;
  role: string;
  status: "ok" | "degraded" | "unavailable" | "not_configured";
  detail: string;
  required_for: string;
}

export interface PRProposal {
  run_id: string;
  repo: string;
  base_branch: string;
  proposal_branch: string;
  files_changed: { path: string; diff: string; variants: { id: string; strategy: string; generation: number; time_ms: number; mem_kb: number }[] }[];
  title: string;
  body: string;
  patch_available: boolean;
  pr_created: boolean;
  pr_url?: string | null;
  token_available: boolean;
}

export interface ReportData {
  status: "pending" | "available";
  outcome: string | null;
  markdown: string | null;
  metrics?: Record<string, number>;
  preview_metrics?: Record<string, number>;
}

export const AGENT_COLORS: Record<string, string> = {
  Scout: "#3b82f6",
  Architect: "#94a3b8",
  Mutator: "#10b981",
  Breeder: "#a855f7",
  Guardian: "#3b82f6",
  Adversary: "#ef4444",
  Mathematician: "#8b5cf6",
  BenchmarkEngineer: "#10b981",
  Oracle: "#f59e0b",
  Judge: "#10b981",
  Historian: "#8b5cf6",
  Strategist: "#f59e0b",
  Reporter: "#94a3b8",
  System: "#64748b",
};

export const STATUS_COLORS: Record<string, string> = {
  baseline: "#64748b",
  pending: "#8b5cf6",
  testing: "#8b5cf6",
  verified: "#10b981",
  rejected: "#ef4444",
  extinct: "#475569",
  selected: "#10b981",
};
