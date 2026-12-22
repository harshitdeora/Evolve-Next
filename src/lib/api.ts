// Typed API client — all calls go through same-origin /api (proxied to FastAPI).
import type {
  CandidateDetail,
  CandidateSummary,
  GraphData,
  ImmuneData,
  IntegrationStatus,
  MemoryData,
  PRProposal,
  ParetoPoint,
  RepoAnalysis,
  ReportData,
  RunConfig,
  RunDetail,
  RunSummary,
  StrategyStat,
  Universe,
  VerificationData,
  WorkloadExperiment,
} from "./types";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  if (!res.ok) {
    let detail: unknown = null;
    try {
      const body = await res.json();
      detail = body?.detail ?? body;
    } catch {
      detail = res.statusText;
    }
    const err = new Error(
      typeof detail === "string"
        ? detail
        : ((detail as { message?: string; code?: string })?.message ??
           (detail as { code?: string })?.code ??
           `API error ${res.status}`)
    ) as Error & { status?: number; detail?: unknown };
    err.status = res.status;
    err.detail = detail;
    throw err;
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => req<{ status: string; version: string; uptime_s: number }>("/api/health"),

  analyzeRepo: (url: string) =>
    req<RepoAnalysis>("/api/repo/analyze", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),

  createRun: (repo_url: string, branch: string | null, config: RunConfig) =>
    req<{ run_id: string; summary: Record<string, unknown> }>("/api/runs", {
      method: "POST",
      body: JSON.stringify({ repo_url, branch, config }),
    }),

  listRuns: () => req<RunSummary[]>("/api/runs"),
  getRun: (id: string) => req<RunDetail>(`/api/runs/${id}`),

  control: (id: string, action: "start" | "pause" | "resume" | "stop" | "crash_test") =>
    req<{ ok: boolean; status?: string; detail?: string }>(`/api/runs/${id}/control`, {
      method: "POST",
      body: JSON.stringify({ action }),
    }),

  eventsUrl: (id: string, after = 0) => `/api/runs/${id}/events?after=${after}`,

  graph: (id: string) => req<GraphData>(`/api/runs/${id}/graph`),
  candidates: (id: string, status?: string) =>
    req<CandidateSummary[]>(`/api/runs/${id}/candidates${status ? `?status=${status}` : ""}`),
  candidate: (id: string, cid: string) =>
    req<CandidateDetail>(`/api/runs/${id}/candidates/${cid}`),

  pareto: (id: string) => req<{ points: ParetoPoint[]; objectives: string[] }>(`/api/runs/${id}/pareto`),
  immune: (id: string) => req<ImmuneData>(`/api/runs/${id}/immune`),
  verification: (id: string) => req<VerificationData>(`/api/runs/${id}/verification`),
  universes: (id: string) => req<Universe[]>(`/api/runs/${id}/universes`),
  strategies: (id: string) => req<StrategyStat[]>(`/api/runs/${id}/strategies`),
  workloads: (id: string) => req<{ experiments: WorkloadExperiment[]; note: string }>(`/api/runs/${id}/workloads`),

  memory: (repo?: string) => req<MemoryData>(`/api/memory${repo ? `?repo=${encodeURIComponent(repo)}` : ""}`),

  report: (id: string) => req<ReportData>(`/api/runs/${id}/report`),
  reportExportUrl: (id: string, format: "md" | "json") => `/api/runs/${id}/report/export?format=${format}`,

  prProposal: (id: string) => req<PRProposal>(`/api/runs/${id}/pr-proposal`),
  prCreate: (id: string) =>
    req<{ ok: boolean; pr_url?: string }>(`/api/runs/${id}/pr-create`, {
      method: "POST",
      body: JSON.stringify({ confirm: true }),
    }),
  patchUrl: (id: string) => `/api/runs/${id}/patch`,

  integrations: () => req<IntegrationStatus[]>("/api/settings/integrations"),
};

export function fmtMs(v: number | null | undefined): string {
  if (v == null) return "—";
  if (v < 1) return `${(v * 1000).toFixed(0)} µs`;
  if (v < 1000) return `${v.toFixed(2)} ms`;
  return `${(v / 1000).toFixed(2)} s`;
}

export function fmtKb(v: number | null | undefined): string {
  if (v == null) return "—";
  if (v < 1024) return `${v.toFixed(1)} KB`;
  return `${(v / 1024).toFixed(2)} MB`;
}

export function fmtSpeedup(base: number | null | undefined, cand: number | null | undefined): string {
  if (!base || !cand) return "—";
  return `×${(base / cand).toFixed(1)}`;
}

export function statusColor(status: string): string {
  switch (status) {
    case "verified":
    case "completed":
    case "running":
    case "selected":
      return "text-evolution";
    case "rejected":
    case "failed":
      return "text-immune";
    case "pending":
    case "testing":
    case "paused":
    case "recovering":
      return "text-intelligence";
    case "extinct":
    case "stopped":
      return "text-slate-500";
    default:
      return "text-muted";
  }
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.max(0, Math.floor(diff / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}
