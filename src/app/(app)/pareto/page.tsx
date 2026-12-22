"use client";
// Pareto Explorer — multi-objective trade-offs from NSGA-II island evolution:
// execution time x peak memory x complexity, with the verified frontier and the final pick.
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  ArrowRight, Crosshair, Database, Dna, ShieldCheck, Timer, Wrench,
} from "lucide-react";
import {
  ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";
import {
  Badge, Button, Card, CardTitle, EmptyState, ErrorState, Mono, PageHeader,
  Select, Skeleton, StatCard, statusBadgeColor, Table,
} from "@/components/ui/kit";
import { api, fmtKb, fmtMs, fmtSpeedup } from "@/lib/api";
import { useActiveRun, useRun } from "@/lib/runs";
import type { ParetoPoint } from "@/lib/types";

type ObjKey = "time_ms" | "mem_kb" | "complexity";
type Weights = { time: number; memory: number; maintainability: number };

const OBJECTIVE_OPTIONS: { value: string; label: string }[] = [
  { value: "time_ms", label: "Execution time" },
  { value: "mem_kb", label: "Peak memory" },
  { value: "complexity", label: "Complexity" },
];

const OBJECTIVE_LABEL: Record<ObjKey, string> = {
  time_ms: "execution time",
  mem_kb: "peak memory",
  complexity: "complexity",
};

const truncate = (s: string | null | undefined, n: number): string =>
  !s ? "—" : s.length > n ? `${s.slice(0, n)}…` : s;

const shortMs = (v: number): string =>
  v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v >= 10 ? v.toFixed(0) : v.toFixed(1)}ms`;

const shortKb = (v: number): string =>
  v >= 1024 ? `${(v / 1024).toFixed(1)}MB` : `${Math.round(v)}KB`;

const objTick = (key: ObjKey) => (v: number): string =>
  key === "time_ms" ? shortMs(v) : key === "mem_kb" ? shortKb(v) : v.toFixed(1);

const axisValue = (p: ParetoPoint, key: ObjKey): number | null =>
  key === "time_ms" ? p.time_ms : key === "mem_kb" ? p.mem_kb : p.complexity;

/* ---------------- scatter markers ---------------- */

type MarkerProps = { cx?: number; cy?: number };

function SquareMarker({ cx, cy }: MarkerProps) {
  if (cx == null || cy == null) return <g />;
  return (
    <rect x={cx - 3.5} y={cy - 3.5} width={7} height={7} fill="#64748b" stroke="#080f18" strokeWidth={1} />
  );
}

function DimMarker({ cx, cy }: MarkerProps) {
  if (cx == null || cy == null) return <g />;
  return <circle cx={cx} cy={cy} r={3.5} fill="#475569" fillOpacity={0.5} />;
}

function FrontierMarker({ cx, cy }: MarkerProps) {
  if (cx == null || cy == null) return <g />;
  return <circle cx={cx} cy={cy} r={5} fill="#10b981" stroke="#080f18" strokeWidth={1} />;
}

function SelectedMarker({ cx, cy }: MarkerProps) {
  if (cx == null || cy == null) return <g />;
  return (
    <g style={{ filter: "drop-shadow(0 0 6px rgba(16,185,129,0.9))" }}>
      <circle cx={cx} cy={cy} r={9} fill="#10b981" fillOpacity={0.2} />
      <circle cx={cx} cy={cy} r={5.5} fill="#10b981" stroke="#a7f3d0" strokeWidth={1.2} />
    </g>
  );
}

function ParetoTooltip({ active, payload }: { active?: boolean; payload?: { payload?: ParetoPoint }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  return (
    <div className="max-w-[270px] rounded-lg border border-line bg-lab px-3 py-2 text-[11.5px] shadow-xl">
      <div className="flex items-center gap-2">
        <span className="font-mono text-[12px] text-slate-100">{truncate(p.id, 16)}</span>
        <Badge color={statusBadgeColor(p.status)}>{p.status}</Badge>
      </div>
      <div className="mt-1 text-[11px] text-muted">
        {truncate(p.label, 36)} · <span className="font-mono text-slate-300">{p.target}</span> · gen{" "}
        {p.generation}
        {p.island ? ` · ${p.island}` : ""}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px]">
        <span className="text-slate-500">time <span className="text-slate-100">{fmtMs(p.time_ms)}</span></span>
        <span className="text-slate-500">mem <span className="text-slate-100">{fmtKb(p.mem_kb)}</span></span>
        <span className="text-slate-500">cx <span className="text-slate-100">{p.complexity.toFixed(2)}</span></span>
      </div>
    </div>
  );
}

function ParetoScatterInner({
  baseline,
  dominated,
  frontier,
  selected,
  xKey,
  yKey,
}: {
  baseline: ParetoPoint[];
  dominated: ParetoPoint[];
  frontier: ParetoPoint[];
  selected: ParetoPoint[];
  xKey: ObjKey;
  yKey: ObjKey;
}) {
  return (
    <div className="h-[360px]">
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 12, right: 18, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="#1e2d42" strokeDasharray="3 6" />
          <XAxis
            type="number"
            dataKey={xKey}
            domain={["auto", "auto"]}
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            stroke="#1e2d42"
            tickFormatter={objTick(xKey)}
            allowDecimals={xKey === "complexity"}
          />
          <YAxis
            type="number"
            dataKey={yKey}
            domain={["auto", "auto"]}
            width={58}
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            stroke="#1e2d42"
            tickFormatter={objTick(yKey)}
            allowDecimals={yKey === "complexity"}
          />
          <Tooltip content={<ParetoTooltip />} cursor={{ stroke: "#334155", strokeDasharray: "4 4" }} />
          <Scatter data={baseline} fill="#64748b" shape={SquareMarker} isAnimationActive={false} />
          <Scatter data={dominated} fill="#475569" shape={DimMarker} isAnimationActive={false} />
          <Scatter data={frontier} fill="#10b981" shape={FrontierMarker} isAnimationActive={false} />
          {selected.length > 0 && (
            <Scatter data={selected} fill="#10b981" shape={SelectedMarker} isAnimationActive={false} />
          )}
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

const ScatterPlot = dynamic(async () => ({ default: ParetoScatterInner }), {
  ssr: false,
  loading: () => <div className="h-[360px] animate-pulse rounded-lg bg-slate-800/40" />,
});

/* ---------------- small building blocks ---------------- */

function LegendRow() {
  const Item = ({ swatch, label }: { swatch: ReactNode; label: string }) => (
    <span className="flex items-center gap-1.5">
      {swatch}
      {label}
    </span>
  );
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-muted">
      <Item swatch={<span className="h-2 w-2 rounded-[2px] bg-[#64748b]" />} label="baseline" />
      <Item swatch={<span className="h-2 w-2 rounded-full bg-[#475569] opacity-60" />} label="dominated" />
      <Item swatch={<span className="h-2.5 w-2.5 rounded-full bg-[#10b981]" />} label="pareto front" />
      <Item swatch={<span className="h-2.5 w-2.5 rounded-full bg-[#10b981] ring-2 ring-[#10b981]/40" />} label="selected" />
    </div>
  );
}

function WeightSlider({
  icon,
  label,
  value,
  onChange,
  accent,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  onChange: (v: number) => void;
  accent: string;
}) {
  return (
    <div className="mb-4 last:mb-0">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="flex items-center gap-2 text-[12.5px] text-slate-300">
          {icon}
          {label}
        </span>
        <span className="font-mono text-[12px] text-slate-100">{value.toFixed(2)}</span>
      </div>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className={`w-full ${accent}`}
      />
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton lines={2} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-[86px] animate-pulse rounded-xl border border-line bg-lab" />
        ))}
      </div>
      <div className="h-[360px] animate-pulse rounded-xl border border-line bg-lab" />
    </div>
  );
}

/* ---------------- page ---------------- */

export default function ParetoPage() {
  const { activeId, runs, setActive, loading: runsLoading } = useActiveRun();
  const { run } = useRun(activeId, 4000);
  const running = run?.status === "running";

  const [data, setData] = useState<{ points: ParetoPoint[]; objectives: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [xKey, setXKey] = useState<ObjKey>("time_ms");
  const [yKey, setYKey] = useState<ObjKey>("mem_kb");
  const [weights, setWeights] = useState<Weights>({ time: 0.6, memory: 0.5, maintainability: 0.4 });

  // drop stale data when switching runs
  useEffect(() => {
    setData(null);
    setError(null);
  }, [activeId]);

  // initial load + 4s poll while the run is live
  useEffect(() => {
    if (!activeId) return;
    let stop = false;
    const load = () => {
      api.pareto(activeId)
        .then((d) => {
          if (!stop) {
            setData(d);
            setError(null);
          }
        })
        .catch((e) => {
          if (!stop) setError(e instanceof Error ? e.message : "Failed to load pareto data");
        });
    };
    load();
    if (!running) return () => { stop = true; };
    const t = setInterval(load, 4000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [activeId, running]);

  const points = data?.points ?? [];
  const candidates = useMemo(() => points.filter((p) => !p.is_baseline), [points]);
  const frontierCount = points.filter((p) => p.is_pareto && !p.is_baseline).length;
  const dominatedCount = points.filter((p) => !p.is_baseline && p.dominated && !p.is_pareto).length;
  const targets = useMemo(() => [...new Set(points.map((p) => p.target))], [points]);
  const hasCandidates = candidates.length > 0;

  const plotSeries = useMemo(() => {
    const pts = points.filter((p) => axisValue(p, xKey) != null && axisValue(p, yKey) != null);
    return {
      baseline: pts.filter((p) => p.is_baseline),
      dominated: pts.filter((p) => !p.is_baseline && p.dominated && !p.is_pareto),
      frontier: pts.filter((p) => !p.is_baseline && p.is_pareto),
      selected: pts.filter((p) => p.selected),
    };
  }, [points, xKey, yKey]);

  const tableRows = useMemo(
    () =>
      [...candidates].sort((a, b) => {
        if (a.is_pareto !== b.is_pareto) return a.is_pareto ? -1 : 1;
        return (a.time_ms ?? Number.POSITIVE_INFINITY) - (b.time_ms ?? Number.POSITIVE_INFINITY);
      }),
    [candidates],
  );

  const perTarget = useMemo(
    () =>
      targets.map((t) => {
        const base = points.find((p) => p.target === t && p.is_baseline) ?? null;
        const verifiedLike = candidates.filter(
          (p) =>
            p.target === t &&
            (p.status === "verified" || p.status === "extinct" || p.selected) &&
            p.time_ms != null,
        );
        const best = verifiedLike.length
          ? verifiedLike.reduce((a, b) => ((b.time_ms as number) < (a.time_ms as number) ? b : a))
          : null;
        return { target: t, base, best };
      }),
    [targets, points, candidates],
  );

  // local preview of the selection utility under the current slider weights
  const topPicks = useMemo(() => {
    const scorable = candidates.filter((p) => p.time_ms != null && p.mem_kb != null);
    if (scorable.length === 0) return [];
    const tArr = scorable.map((p) => p.time_ms as number);
    const mArr = scorable.map((p) => p.mem_kb as number);
    const cArr = scorable.map((p) => p.complexity);
    const nrm = (arr: number[], v: number) => {
      const mn = Math.min(...arr);
      const span = Math.max(...arr) - mn;
      return span > 0 ? (v - mn) / span : 0;
    };
    return scorable
      .map((p) => ({
        p,
        u:
          weights.time * (1 - nrm(tArr, p.time_ms as number)) +
          weights.memory * (1 - nrm(mArr, p.mem_kb as number)) +
          weights.maintainability * (1 - nrm(cArr, p.complexity)),
      }))
      .sort((a, b) => b.u - a.u)
      .slice(0, 3);
  }, [candidates, weights]);

  const noRuns = !runsLoading && runs.length === 0;
  const showSkeleton = (runsLoading && runs.length === 0) || (activeId != null && !data && !error);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pareto Explorer"
        subtitle="Multi-objective selection from NSGA-II island evolution — execution time, peak memory and complexity trade-offs, with the verified frontier and the final pick highlighted."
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
                {running ? "live · 4s poll" : "final data"}
              </Badge>
            )}
          </>
        }
      />

      {error && <ErrorState message={error} />}

      {noRuns ? (
        <EmptyState
          title="No runs in the database yet"
          hint="Start a night-shift run — pareto analytics populate as generations complete."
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
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Candidate points" value={candidates.length} sub="scored variants plotted" />
            <StatCard label="Pareto front" value={frontierCount} accent="text-evolution" sub="non-dominated set" />
            <StatCard label="Dominated" value={dominatedCount} accent="text-slate-300" sub="beaten on all objectives" />
            <StatCard label="Targets" value={targets.length} accent="text-verification" sub="benchmark functions" />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            {/* objective-space scatter */}
            <Card className="lg:col-span-2">
              <CardTitle
                right={
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10.5px] text-slate-500">X</span>
                    <Select
                      value={xKey}
                      onChange={(v) => setXKey(v as ObjKey)}
                      options={OBJECTIVE_OPTIONS}
                      className="w-[132px]"
                    />
                    <span className="mx-0.5 font-mono text-[10.5px] text-slate-500">Y</span>
                    <Select
                      value={yKey}
                      onChange={(v) => setYKey(v as ObjKey)}
                      options={OBJECTIVE_OPTIONS}
                      className="w-[132px]"
                    />
                  </div>
                }
              >
                Objective space
              </CardTitle>
              {hasCandidates ? (
                <>
                  <LegendRow />
                  <ScatterPlot
                    baseline={plotSeries.baseline}
                    dominated={plotSeries.dominated}
                    frontier={plotSeries.frontier}
                    selected={plotSeries.selected}
                    xKey={xKey}
                    yKey={yKey}
                  />
                  <div className="mt-2 text-center text-[10.5px] text-slate-600">
                    X → {OBJECTIVE_LABEL[xKey]} · Y → {OBJECTIVE_LABEL[yKey]} · hover a point for detail
                  </div>
                </>
              ) : (
                <EmptyState
                  title="No candidate points yet"
                  hint="Candidates appear once the first generation is benchmarked. Baseline squares are measured during the baseline phase; verified variants join the frontier as they are scored."
                />
              )}
            </Card>

            {/* objective preferences */}
            <Card>
              <CardTitle>Objective preferences</CardTitle>
              <p className="mb-4 text-[12px] leading-relaxed text-muted">
                These weights influence the final selection utility over the verified frontier. Time
                and memory preferences re-rank the live preview below; the maintainability weight
                drives the complexity penalty inside the same utility.
              </p>
              <WeightSlider
                icon={<Timer size={14} strokeWidth={1.8} className="text-evolution" />}
                label="Execution time"
                value={weights.time}
                onChange={(v) => setWeights((w) => ({ ...w, time: v }))}
                accent="accent-evolution"
              />
              <WeightSlider
                icon={<Database size={14} strokeWidth={1.8} className="text-verification" />}
                label="Peak memory"
                value={weights.memory}
                onChange={(v) => setWeights((w) => ({ ...w, memory: v }))}
                accent="accent-verification"
              />
              <WeightSlider
                icon={<Wrench size={14} strokeWidth={1.8} className="text-intelligence" />}
                label="Maintainability"
                value={weights.maintainability}
                onChange={(v) => setWeights((w) => ({ ...w, maintainability: v }))}
                accent="accent-intelligence"
              />

              <div className="mt-4 border-t border-line pt-3.5">
                <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                  Live top picks under current weights
                </div>
                {topPicks.length === 0 ? (
                  <div className="text-[12px] text-muted">Waiting for scored candidates…</div>
                ) : (
                  <div className="space-y-1">
                    {topPicks.map(({ p, u }, i) => (
                      <div key={p.id} className="flex items-center gap-2.5 rounded-lg bg-lab-2 px-2.5 py-1.5 text-[12px]">
                        <span className="w-5 shrink-0 font-mono text-[11px] text-slate-500">#{i + 1}</span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-200" title={p.id}>
                          {truncate(p.id, 12)}
                        </span>
                        <span className="truncate text-[11px] text-muted">{p.target}</span>
                        <span className="ml-auto shrink-0 font-mono text-[12px] text-evolution">{u.toFixed(3)}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="mt-2 text-[10.5px] leading-relaxed text-slate-600">
                  Local preview only — the engine&apos;s final selection also weighs hard-constraint
                  outcomes.
                </div>
              </div>

              <div className="mt-4 rounded-lg border border-line bg-lab-2 px-3.5 py-3">
                <div className="mb-1 flex items-center gap-1.5 text-[12px] font-medium text-slate-300">
                  <ShieldCheck size={14} strokeWidth={1.8} className="text-evolution" />
                  Hard constraints first
                </div>
                <p className="text-[11.5px] leading-relaxed text-muted">
                  Preferences refine selection but never bypass candidate eligibility: correctness,
                  security and quality checks are hard constraints applied before Pareto ranking.
                </p>
              </div>
            </Card>
          </div>

          {/* baseline vs best per target */}
          <section>
            <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-slate-300">
              <Crosshair size={14} strokeWidth={1.8} className="text-evolution" />
              Baseline vs best verified · per target
            </div>
            {perTarget.length === 0 ? (
              <EmptyState
                title="No targets measured yet"
                hint="Baselines appear once the BenchmarkEngineer finishes the first measurement sweep."
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {perTarget.map(({ target, base, best }) => (
                  <div key={target} className="rounded-xl border border-line bg-lab px-4 py-3">
                    <div className="truncate font-mono text-[12px] text-slate-300" title={target}>
                      {target}
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2 font-mono text-[13px]">
                      <span className="text-slate-500">{fmtMs(base?.time_ms ?? null)}</span>
                      <ArrowRight size={13} strokeWidth={1.8} className="shrink-0 text-slate-600" />
                      <span className="font-semibold text-evolution">{fmtMs(best?.time_ms ?? null)}</span>
                      <Badge color="green" className="ml-auto">
                        {fmtSpeedup(base?.time_ms ?? null, best?.time_ms ?? null)}
                      </Badge>
                    </div>
                    <div className="mt-1 text-[10.5px] text-muted">
                      {best ? `best verified · gen ${best.generation}` : "no verified candidate yet"}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* candidate table */}
          <Card>
            <CardTitle
              right={
                <span className="font-mono text-[11px] text-muted">
                  {tableRows.length} candidates · {frontierCount} on front
                </span>
              }
            >
              Candidate table
            </CardTitle>
            {tableRows.length === 0 ? (
              <EmptyState
                title="No candidate variants yet"
                hint="Variants appear after the first generation produces scored offspring."
              />
            ) : (
              <div className="max-h-96 overflow-y-auto">
                <Table head={["variant", "label", "target", "time", "memory", "complexity", "island", "selected"]}>
                  {tableRows.map((p) => (
                    <tr key={p.id} className="transition-colors hover:bg-lab-2/60">
                      <td className="px-3.5 py-2">
                        <span className="flex items-center gap-2">
                          {p.is_pareto && (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-evolution" title="on the Pareto front" />
                          )}
                          <span className="font-mono text-[11.5px] text-slate-200" title={p.id}>
                            {truncate(p.id, 12)}
                          </span>
                        </span>
                      </td>
                      <td className="max-w-[200px] truncate px-3.5 py-2 text-[12px] text-muted" title={p.label}>
                        {p.label}
                      </td>
                      <td className="px-3.5 py-2 font-mono text-[11.5px] text-slate-300">{truncate(p.target, 18)}</td>
                      <td className="px-3.5 py-2 font-mono text-[12px] text-slate-200">{fmtMs(p.time_ms)}</td>
                      <td className="px-3.5 py-2 font-mono text-[12px] text-slate-300">{fmtKb(p.mem_kb)}</td>
                      <td className="px-3.5 py-2 font-mono text-[12px] text-slate-300">{p.complexity.toFixed(2)}</td>
                      <td className="px-3.5 py-2">
                        {p.island ? <Mono className="text-slate-400">{p.island}</Mono> : <span className="text-slate-600">—</span>}
                      </td>
                      <td className="px-3.5 py-2">
                        {p.selected ? <Badge color="green">selected</Badge> : <span className="text-slate-600">—</span>}
                      </td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
