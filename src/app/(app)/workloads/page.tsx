"use client";
// Predictive Workload Analysis (Oracle) — controlled scaling experiments on
// representative workloads: baseline vs candidate across input-size factors.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { AlertTriangle, ArrowRight, Dna } from "lucide-react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";
import {
  Badge, Button, Card, CardTitle, EmptyState, ErrorState, PageHeader,
  Select, Skeleton, StatCard, Table,
} from "@/components/ui/kit";
import { api, fmtKb, fmtMs, fmtSpeedup } from "@/lib/api";
import { useActiveRun, useRun } from "@/lib/runs";
import type { WorkloadExperiment } from "@/lib/types";

const truncate = (s: string | null | undefined, n: number): string =>
  !s ? "—" : s.length > n ? `${s.slice(0, n)}…` : s;

const shortMs = (v: number): string =>
  v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v >= 10 ? v.toFixed(0) : v.toFixed(1)}ms`;

type Verdict = { label: string; color: "green" | "amber" | "slate" };

/** Compare speedup at the highest factor vs factor 1. */
function scalingVerdict(sizes: WorkloadExperiment["sizes"]): Verdict {
  const sorted = [...sizes].sort((a, b) => a.factor - b.factor);
  const sp = (r?: { base_ms: number | null; cand_ms: number | null }): number | null =>
    r && r.base_ms != null && r.cand_ms != null && r.cand_ms > 0 ? r.base_ms / r.cand_ms : null;
  const s1 = sp(sorted[0]);
  const s2 = sp(sorted[sorted.length - 1]);
  if (sorted.length < 2 || s1 == null || s2 == null) return { label: "insufficient data", color: "slate" };
  if (s2 >= s1) return { label: "scales well", color: "green" };
  const degrade = (s1 - s2) / s1;
  if (degrade > 0.3) return { label: "scaling risk", color: "amber" };
  return { label: "stable", color: "slate" };
}

/* ---------------- chart ---------------- */

type Row = { factor: string; base_ms: number | null; cand_ms: number | null };

function WorkloadTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { dataKey?: string; value?: number | null }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  const get = (k: string) => payload.find((p) => p.dataKey === k)?.value ?? null;
  const base = get("base_ms");
  const cand = get("cand_ms");
  return (
    <div className="rounded-lg border border-line bg-lab px-3 py-2 text-[11.5px] shadow-xl">
      <div className="font-mono text-[12px] text-slate-100">{label}</div>
      <div className="mt-1 space-y-0.5 font-mono text-[11px]">
        <div className="text-slate-500">
          baseline <span className="text-slate-300">{fmtMs(base)}</span>
        </div>
        <div className="text-slate-500">
          candidate <span className="text-evolution">{fmtMs(cand)}</span>
        </div>
        <div className="text-slate-500">
          speedup <span className="text-amber-300">{fmtSpeedup(base, cand)}</span>
        </div>
      </div>
    </div>
  );
}

function WorkloadLines({ sizes }: { sizes: WorkloadExperiment["sizes"] }) {
  const data: Row[] = [...sizes]
    .sort((a, b) => a.factor - b.factor)
    .map((s) => ({ factor: `×${s.factor}`, base_ms: s.base_ms, cand_ms: s.cand_ms }));
  return (
    <div className="h-[220px]">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 16, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="#1e2d42" strokeDasharray="3 6" />
          <XAxis dataKey="factor" tick={{ fill: "#94a3b8", fontSize: 11 }} stroke="#1e2d42" />
          <YAxis
            width={58}
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            stroke="#1e2d42"
            tickFormatter={(v: number) => shortMs(v)}
          />
          <Tooltip content={<WorkloadTooltip />} />
          <Line
            type="monotone"
            dataKey="base_ms"
            name="baseline"
            stroke="#64748b"
            strokeWidth={2}
            strokeDasharray="6 4"
            dot={{ r: 2.5, fill: "#64748b" }}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="cand_ms"
            name="candidate"
            stroke="#10b981"
            strokeWidth={2.2}
            dot={{ r: 3, fill: "#10b981" }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

const WorkloadChart = dynamic(async () => ({ default: WorkloadLines }), {
  ssr: false,
  loading: () => <div className="h-[220px] animate-pulse rounded-lg bg-slate-800/40" />,
});

/* ---------------- small building blocks ---------------- */

function LoadingSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton lines={2} />
      <div className="h-[110px] animate-pulse rounded-xl border border-line bg-lab" />
      <div className="h-[380px] animate-pulse rounded-xl border border-line bg-lab" />
    </div>
  );
}

/* ---------------- page ---------------- */

export default function WorkloadsPage() {
  const { activeId, runs, setActive, loading: runsLoading } = useActiveRun();
  const { run } = useRun(activeId, 5000);
  const running = run?.status === "running";

  const [data, setData] = useState<{ experiments: WorkloadExperiment[]; note: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setError(null);
  }, [activeId]);

  // initial load + 5s poll while the run is live
  useEffect(() => {
    if (!activeId) return;
    let stop = false;
    const load = () => {
      api.workloads(activeId)
        .then((d) => {
          if (!stop) {
            setData(d);
            setError(null);
          }
        })
        .catch((e) => {
          if (!stop) setError(e instanceof Error ? e.message : "Failed to load workload data");
        });
    };
    load();
    if (!running) return () => { stop = true; };
    const t = setInterval(load, 5000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [activeId, running]);

  const experiments = data?.experiments ?? [];
  const note = data?.note ?? "";

  const { uniqueTargets, riskCount, bestTop } = useMemo(() => {
    const targets = new Set(experiments.map((e) => e.target));
    const topSpeedups: number[] = [];
    let risks = 0;
    for (const e of experiments) {
      if (scalingVerdict(e.sizes).label === "scaling risk") risks += 1;
      const sorted = [...e.sizes].sort((a, b) => a.factor - b.factor);
      const last = sorted[sorted.length - 1];
      if (last && last.base_ms != null && last.cand_ms != null && last.cand_ms > 0) {
        topSpeedups.push(last.base_ms / last.cand_ms);
      }
    }
    return {
      uniqueTargets: targets.size,
      riskCount: risks,
      bestTop: topSpeedups.length ? Math.max(...topSpeedups) : null,
    };
  }, [experiments]);

  const noRuns = !runsLoading && runs.length === 0;
  const showSkeleton = (runsLoading && runs.length === 0) || (activeId != null && !data && !error);
  const isEmpty = data != null && experiments.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Predictive Workload Analysis"
        subtitle="The Oracle replays target workloads at scaled input sizes to expose how candidates behave beyond the benchmark harness — including where their speedup collapses."
        actions={
          <>
            {runs.length > 0 && (
              <Select
                value={activeId ?? ""}
                onChange={setActive}
                className="max-w-[320px]"
                options={runs.map((r) => ({
                  value: r.run_id,
                  label: `${r.repo_name} · ${r.run_id.slice(0, 10)} · ${r.status}`,
                }))}
              />
            )}
            {activeId && (
              <Badge color={running ? "green" : "slate"}>
                {running && <span className="h-1.5 w-1.5 rounded-full bg-evolution animate-pulse-dot" />}
                {running ? "live · 5s poll" : "final data"}
              </Badge>
            )}
          </>
        }
      />

      {error && <ErrorState message={error} />}

      {noRuns ? (
        <EmptyState
          title="No runs in the database yet"
          hint="Start a night-shift run — workload experiments execute at the end of a run on the selected candidate."
          action={
            <Link href="/connect">
              <Button variant="primary">
                <Dna size={14} /> Start a Night Shift
              </Button>
            </Link>
          }
        />
      ) : !activeId ? (
        <EmptyState
          title="Selecting a run…"
          hint="The run list is being fetched. If nothing appears, start a run from the Connect page."
          action={
            <Link href="/connect">
              <Button variant="primary">
                <Dna size={14} /> Start a Night Shift
              </Button>
            </Link>
          }
        />
      ) : showSkeleton ? (
        <LoadingSkeleton />
      ) : (
        <>
          {/* honest framing banner */}
          <div className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/5 px-5 py-4">
            <AlertTriangle size={17} strokeWidth={1.8} className="mt-0.5 shrink-0 text-amber-400" />
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-amber-400">
                These are controlled experiments on representative workloads — NOT guaranteed
                production forecasts.
              </div>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
                The Oracle replays each target&apos;s workload at scaled input sizes (×1 → ×2 → ×4)
                on identical hardware inside the same sandbox. Relative scaling behaviour is
                meaningful; absolute numbers stay environment-specific. A candidate whose speedup
                collapses at larger factors is flagged instead of celebrated.
              </p>
              {note && (
                <p className="mt-2 border-t border-amber-500/20 pt-2 text-[12px] italic leading-relaxed text-slate-400">
                  {note}
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-muted">
                <span className="flex items-center gap-1.5">
                  <Badge color="green">scales well</Badge> speedup holds or improves at the highest factor
                </span>
                <span className="flex items-center gap-1.5">
                  <Badge color="slate">stable</Badge> speedup degrades ≤30%
                </span>
                <span className="flex items-center gap-1.5">
                  <Badge color="amber">scaling risk</Badge> speedup degrades &gt;30% vs factor 1
                </span>
              </div>
            </div>
          </div>

          {isEmpty ? (
            <EmptyState
              title="No workload experiments yet"
              hint="The Oracle runs workload simulation at the end of a run, on the selected candidate — experiments land here once the run reaches its final phase."
            />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <StatCard label="Experiments" value={experiments.length} sub="target × candidate pairs" />
                <StatCard label="Targets covered" value={uniqueTargets} accent="text-verification" sub="workloads replayed" />
                <StatCard
                  label="Scaling risks"
                  value={riskCount}
                  accent={riskCount > 0 ? "text-amber-400" : "text-slate-100"}
                  sub="speedup collapse >30%"
                />
                <StatCard
                  label="Best top-factor speedup"
                  value={bestTop != null ? `×${bestTop.toFixed(1)}` : "—"}
                  accent="text-evolution"
                  sub="at the highest factor tested"
                />
              </div>

              {experiments.map((e) => {
                const verdict = scalingVerdict(e.sizes);
                const sorted = [...e.sizes].sort((a, b) => a.factor - b.factor);
                return (
                  <Card key={`${e.target}-${e.variant_id}`}>
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-baseline gap-2.5">
                        <span className="truncate font-mono text-[13.5px] text-slate-100" title={e.target}>
                          {e.target}
                        </span>
                        <span className="truncate font-mono text-[11px] text-muted" title={e.variant_id}>
                          {truncate(e.variant_id, 14)}
                        </span>
                      </div>
                      <Badge color={verdict.color}>{verdict.label}</Badge>
                    </div>

                    <div className="grid gap-5 lg:grid-cols-3">
                      {/* timing scaling chart */}
                      <div className="lg:col-span-2">
                        <div className="mb-2 flex flex-wrap items-center gap-4 text-[11px] text-muted">
                          <span className="flex items-center gap-1.5">
                            <span className="inline-block h-0 w-4 border-t-2 border-dashed border-[#64748b]" />
                            baseline ms
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="inline-block h-0 w-4 border-t-2 border-[#10b981]" />
                            candidate ms
                          </span>
                          <span className="text-slate-600">input size factor →</span>
                        </div>
                        <WorkloadChart sizes={e.sizes} />
                      </div>

                      {/* memory per factor */}
                      <div>
                        <div className="mb-2 text-[11px] text-muted">
                          peak memory per factor · base → candidate
                        </div>
                        <div className="space-y-1.5">
                          {sorted.map((s) => (
                            <div
                              key={s.factor}
                              className="flex items-center justify-between gap-2 rounded-lg border border-line bg-lab-2 px-3 py-1.5 font-mono text-[11px]"
                            >
                              <span className="text-slate-300">×{s.factor}</span>
                              <span className="text-muted">{fmtKb(s.base_mem_kb)}</span>
                              <ArrowRight size={12} strokeWidth={1.8} className="shrink-0 text-slate-600" />
                              <span className="text-evolution">{fmtKb(s.cand_mem_kb)}</span>
                            </div>
                          ))}
                          {sorted.length === 0 && (
                            <div className="text-[12px] text-muted">No size rows recorded.</div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* full size table */}
                    <div className="mt-5">
                      <Table head={["factor", "scenario", "baseline", "candidate", "speedup", "base mem", "cand mem"]}>
                        {sorted.map((s) => (
                          <tr key={s.factor} className="transition-colors hover:bg-lab-2/60">
                            <td className="px-3.5 py-2 font-mono text-[12px] text-slate-200">×{s.factor}</td>
                            <td className="max-w-[220px] px-3.5 py-2 text-[12px] leading-snug text-muted">
                              {s.scenario || "—"}
                            </td>
                            <td className="px-3.5 py-2 font-mono text-[12px] text-slate-300">{fmtMs(s.base_ms)}</td>
                            <td className="px-3.5 py-2 font-mono text-[12px] text-evolution">{fmtMs(s.cand_ms)}</td>
                            <td className="px-3.5 py-2 font-mono text-[12px] text-amber-300">
                              {fmtSpeedup(s.base_ms, s.cand_ms)}
                            </td>
                            <td className="px-3.5 py-2 font-mono text-[11.5px] text-muted">{fmtKb(s.base_mem_kb)}</td>
                            <td className="px-3.5 py-2 font-mono text-[11.5px] text-muted">{fmtKb(s.cand_mem_kb)}</td>
                          </tr>
                        ))}
                      </Table>
                    </div>
                  </Card>
                );
              })}
            </>
          )}
        </>
      )}
    </div>
  );
}
