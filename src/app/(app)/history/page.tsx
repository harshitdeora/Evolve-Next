"use client";
// Run history: filterable run table with run-selection, side-by-side comparison
// of two runs, and quick links to report / pull-request pages for completed runs.
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowRight, FileText, GitPullRequest, RefreshCw, Search, X,
} from "lucide-react";
import {
  Badge, Button, Card, CardTitle, EmptyState, Mono, PageHeader, Select,
  Skeleton, statusBadgeColor, Table,
} from "@/components/ui/kit";
import { timeAgo } from "@/lib/api";
import { setActiveRunId, useRuns } from "@/lib/runs";
import type { RunSummary } from "@/lib/types";

const STATUS_OPTIONS = ["all", "running", "completed", "failed", "stopped", "paused"];

export default function HistoryPage() {
  const router = useRouter();
  const { runs, loading, refresh } = useRuns();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selected, setSelected] = useState<string[]>([]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return runs.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.repo_name?.toLowerCase().includes(q) ||
        r.run_id?.toLowerCase().includes(q) ||
        r.status?.toLowerCase().includes(q) ||
        r.outcome?.toLowerCase().includes(q)
      );
    });
  }, [runs, query, statusFilter]);

  const compareRuns = useMemo(() => {
    return selected
      .map((id) => runs.find((r) => r.run_id === id))
      .filter((r): r is RunSummary => Boolean(r))
      .slice(0, 2);
  }, [selected, runs]);

  const openRun = (id: string) => {
    setActiveRunId(id);
    router.push(`/dashboard/${id}`);
  };

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return prev;
      return [...prev, id];
    });
  };

  const clearSelection = () => setSelected([]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Run History"
        subtitle="Every night shift the engine has executed, with durable checkpoints. Select two runs to compare outcomes side by side."
        actions={
          <Button variant="default" onClick={refresh} title="refresh run list">
            <RefreshCw size={14} /> Refresh
          </Button>
        }
      />

      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-600" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search repo, run id, status, outcome…"
            className="w-full rounded-lg border border-line bg-lab-2 py-2 pl-9 pr-3 text-[12.5px] text-slate-200 placeholder:text-slate-600 outline-none focus:border-verification"
          />
        </div>
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          options={STATUS_OPTIONS.map((s) => ({ value: s, label: s === "all" ? "all statuses" : s }))}
          className="capitalize"
        />
        <span className="font-mono text-[11px] text-muted">
          {filtered.length}/{runs.length} runs
        </span>
      </div>

      {/* content */}
      {loading ? (
        <Card><Skeleton lines={6} /></Card>
      ) : runs.length === 0 ? (
        <EmptyState
          title="No runs yet"
          hint="Connect a repository and start your first night shift — every run is checkpointed and recorded here."
          action={
            <Link href="/connect">
              <Button variant="primary">Connect a repository</Button>
            </Link>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No runs match the current filters"
          hint="Adjust the search text or status filter."
          action={
            <Button variant="default" onClick={() => { setQuery(""); setStatusFilter("all"); }}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <Table
          head={["cmp", "run id", "repo", "branch", "status", "outcome", "preset", "gen", "verified", "rejected", "created", "finished", "actions"]}
        >
          {filtered.map((r) => {
            const checked = selected.includes(r.run_id);
            const selectionBlocked = !checked && selected.length >= 2;
            const completed = r.status === "completed";
            return (
              <tr
                key={r.run_id}
                onClick={() => openRun(r.run_id)}
                className="cursor-pointer transition-colors hover:bg-lab-2"
              >
                <td
                  className="px-3 py-2.5"
                  title="select for comparison"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSelect(r.run_id)}
                    disabled={selectionBlocked}
                    aria-label={`select run ${r.run_id} for comparison`}
                    title={selectionBlocked ? "up to 2 runs can be compared" : "select for comparison"}
                    className="h-3.5 w-3.5 cursor-pointer accent-emerald-500 disabled:cursor-not-allowed disabled:opacity-30"
                  />
                </td>
                <td className="px-3 py-2.5">
                  <span title={r.run_id}>
                    <Mono className="text-slate-300">{r.run_id.slice(0, 12)}</Mono>
                  </span>
                </td>
                <td className="max-w-[160px] truncate px-3 py-2.5 text-slate-200">{r.repo_name}</td>
                <td className="px-3 py-2.5 font-mono text-[11.5px] text-slate-400">{r.branch}</td>
                <td className="px-3 py-2.5">
                  <Badge color={statusBadgeColor(r.status)}>
                    {r.status === "running" && (
                      <span className="h-1.5 w-1.5 rounded-full bg-evolution animate-pulse-dot" />
                    )}
                    {r.status}
                  </Badge>
                </td>
                <td className="px-3 py-2.5">
                  {r.outcome ? (
                    <Badge color={statusBadgeColor(r.outcome)}>{r.outcome}</Badge>
                  ) : (
                    <span className="text-slate-600">—</span>
                  )}
                </td>
                <td className="px-3 py-2.5 font-mono text-[11.5px] text-muted">{r.preset ?? "—"}</td>
                <td className="px-3 py-2.5 font-mono text-[12px] text-slate-300">{r.generation}</td>
                <td className="px-3 py-2.5 font-mono text-[12px] text-evolution">{r.variants_verified}</td>
                <td className="px-3 py-2.5 font-mono text-[12px] text-immune">{r.variants_rejected}</td>
                <td className="px-3 py-2.5 text-[11.5px] text-muted">{timeAgo(r.created_at)}</td>
                <td className="px-3 py-2.5 text-[11.5px] text-muted">
                  {r.finished_at ? timeAgo(r.finished_at) : "—"}
                </td>
                <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                  {completed && (
                    <span className="flex items-center gap-1.5">
                      <Link href={`/report?run=${r.run_id}`}>
                        <Button variant="ghost" className="px-2 py-1 text-[11px]" title="open morning report">
                          <FileText size={13} /> Report
                        </Button>
                      </Link>
                      <Link href={`/pull-request?run=${r.run_id}`}>
                        <Button variant="ghost" className="px-2 py-1 text-[11px]" title="open draft pull request">
                          <GitPullRequest size={13} /> PR
                        </Button>
                      </Link>
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </Table>
      )}

      {/* comparison panel */}
      {compareRuns.length === 2 && (
        <Card>
          <CardTitle
            right={
              <Button variant="ghost" onClick={clearSelection} className="px-2 py-1 text-[11px]">
                <X size={13} /> clear comparison
              </Button>
            }
          >
            Run comparison
          </CardTitle>
          <div className="grid grid-cols-[130px_1fr_1fr] items-stretch gap-x-3 rounded-lg border border-line bg-lab-2">
            <div className="col-span-3 grid grid-cols-[130px_1fr_1fr] gap-x-3 border-b border-line bg-lab-2/60 px-3.5 py-2.5">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-slate-600">metric</span>
              {compareRuns.map((r) => (
                <div key={r.run_id} className="flex min-w-0 flex-wrap items-center gap-2">
                  <span title={r.run_id}>
                    <Mono className="truncate text-slate-200">{r.run_id.slice(0, 14)}</Mono>
                  </span>
                  <Badge color={statusBadgeColor(r.status)}>{r.status}</Badge>
                </div>
              ))}
            </div>
            <CompareRow label="repo" values={compareRuns.map((r) => r.repo_name)} />
            <CompareRow
              label="duration"
              values={compareRuns.map((r) => fmtDuration(r.created_at, r.finished_at))}
            />
            <CompareRow
              label="generations"
              values={compareRuns.map((r) => String(r.generation))}
              highlight={betterOf(compareRuns.map((r) => r.generation), "max")}
            />
            <CompareRow
              label="verified"
              values={compareRuns.map((r) => String(r.variants_verified))}
              highlight={betterOf(compareRuns.map((r) => r.variants_verified), "max")}
            />
            <CompareRow
              label="rejected"
              values={compareRuns.map((r) => String(r.variants_rejected))}
              highlight={betterOf(compareRuns.map((r) => r.variants_rejected), "min")}
            />
            <CompareRow
              label="outcome"
              values={compareRuns.map((r) => r.outcome ?? "—")}
              mono
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11.5px] text-muted">
              Comparison is derived from persisted run records only — no re-execution happens here.
            </p>
            <div className="flex items-center gap-2 text-[12px]">
              {compareRuns.map((r) => (
                <Button key={r.run_id} variant="default" onClick={() => openRun(r.run_id)}>
                  Open <Mono className="ml-1">{r.run_id.slice(0, 10)}</Mono>
                  <ArrowRight size={13} />
                </Button>
              ))}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

function CompareRow({
  label, values, highlight, mono = false,
}: {
  label: string;
  values: string[];
  highlight?: (boolean | undefined)[];
  mono?: boolean;
}) {
  return (
    <>
      <div className="flex items-center px-3.5 py-2.5 text-[11.5px] text-slate-600">{label}</div>
      {values.map((v, i) => (
        <div
          key={i}
          className={`flex items-center border-l border-line px-3.5 py-2.5 font-mono text-[11.5px] ${
            highlight?.[i] ? "text-evolution" : "text-slate-300"
          } ${mono ? "font-mono" : ""}`}
        >
          <span className="min-w-0 break-words">{v}</span>
        </div>
      ))}
    </>
  );
}

/** Returns per-column "is this the best value" flags (undefined when tied/absent). */
function betterOf(values: number[], mode: "max" | "min"): (boolean | undefined)[] {
  if (values.length !== 2 || values.some((v) => v == null)) return [undefined, undefined];
  const [a, b] = values;
  if (a === b) return [undefined, undefined];
  const best = mode === "max" ? Math.max(a, b) : Math.min(a, b);
  return [a === best, b === best];
}

function fmtDuration(createdIso: string, finishedIso: string | null): string {
  if (!finishedIso) return "—";
  const s = Math.max(0, Math.floor((new Date(finishedIso).getTime() - new Date(createdIso).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}
