"use client";
// Adaptive Strategy Analytics — UCB1 bandit allocation over mutation strategies,
// learned purely from verified benchmark outcomes, with cross-run strategy memory.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { BrainCircuit, Dna, RefreshCw, ShieldCheck } from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
} from "recharts";
import {
  Badge, Button, Card, CardTitle, EmptyState, ErrorState, PageHeader,
  Select, Skeleton, StatCard, Table,
} from "@/components/ui/kit";
import { api } from "@/lib/api";
import { useActiveRun, useRun } from "@/lib/runs";
import type { MemoryData, StrategyStat } from "@/lib/types";

const truncate = (s: string | null | undefined, n: number): string =>
  !s ? "—" : s.length > n ? `${s.slice(0, n)}…` : s;

const rewardColor = (v: number): string =>
  v > 0 ? "text-evolution" : v < 0 ? "text-immune" : "text-muted";

/* ---------------- charts ---------------- */

type ChartDatum = { name: string; full: string; avg: number; plays: number };

function AvgTooltip({ active, payload }: { active?: boolean; payload?: { payload?: ChartDatum }[] }) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  return (
    <div className="rounded-lg border border-line bg-lab px-3 py-2 text-[11.5px] shadow-xl">
      <div className="font-mono text-[12px] text-slate-100" title={d.full}>
        {truncate(d.full, 26)}
      </div>
      <div className="mt-1 font-mono text-[11px] text-muted">
        avg reward <span className="text-evolution">{d.avg.toFixed(3)}</span> · {d.plays} plays
      </div>
    </div>
  );
}

function PlaysTooltip({ active, payload }: { active?: boolean; payload?: { payload?: ChartDatum }[] }) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  return (
    <div className="rounded-lg border border-line bg-lab px-3 py-2 text-[11.5px] shadow-xl">
      <div className="font-mono text-[12px] text-slate-100" title={d.full}>
        {truncate(d.full, 26)}
      </div>
      <div className="mt-1 font-mono text-[11px] text-muted">
        <span className="text-slate-100">{d.plays}</span> plays · avg reward {d.avg.toFixed(3)}
      </div>
    </div>
  );
}

function AvgRewardBars({ data }: { data: ChartDatum[] }) {
  const height = Math.max(220, data.length * 36 + 64);
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 8, right: 24, bottom: 4, left: 8 }}>
          <CartesianGrid stroke="#1e2d42" strokeDasharray="3 6" horizontal={false} />
          <XAxis
            type="number"
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            stroke="#1e2d42"
            tickFormatter={(v: number) => v.toFixed(2)}
          />
          <YAxis type="category" dataKey="name" width={148} tick={{ fill: "#94a3b8", fontSize: 11 }} stroke="#1e2d42" />
          <Tooltip content={<AvgTooltip />} cursor={{ fill: "rgba(148,163,184,0.06)" }} />
          <ReferenceLine x={0} stroke="#334155" />
          <Bar dataKey="avg" fill="#10b981" barSize={13} radius={[0, 3, 3, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function PlaysBars({ data }: { data: ChartDatum[] }) {
  const height = Math.max(220, data.length * 36 + 64);
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 8, right: 24, bottom: 4, left: 8 }}>
          <CartesianGrid stroke="#1e2d42" strokeDasharray="3 6" horizontal={false} />
          <XAxis type="number" allowDecimals={false} tick={{ fill: "#94a3b8", fontSize: 11 }} stroke="#1e2d42" />
          <YAxis type="category" dataKey="name" width={148} tick={{ fill: "#94a3b8", fontSize: 11 }} stroke="#1e2d42" />
          <Tooltip content={<PlaysTooltip />} cursor={{ fill: "rgba(148,163,184,0.06)" }} />
          <Bar dataKey="plays" fill="#64748b" barSize={13} radius={[0, 3, 3, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const AvgRewardChart = dynamic(async () => ({ default: AvgRewardBars }), {
  ssr: false,
  loading: () => <div className="h-[220px] animate-pulse rounded-lg bg-slate-800/40" />,
});

const PlaysChart = dynamic(async () => ({ default: PlaysBars }), {
  ssr: false,
  loading: () => <div className="h-[220px] animate-pulse rounded-lg bg-slate-800/40" />,
});

/* ---------------- small building blocks ---------------- */

function LoadingSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton lines={2} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-[86px] animate-pulse rounded-xl border border-line bg-lab" />
        ))}
      </div>
      <div className="h-[280px] animate-pulse rounded-xl border border-line bg-lab" />
    </div>
  );
}

/* ---------------- page ---------------- */

export default function StrategiesPage() {
  const { activeId, runs, setActive, loading: runsLoading } = useActiveRun();
  const { run } = useRun(activeId, 5000);
  const running = run?.status === "running";

  const [data, setData] = useState<StrategyStat[] | null>(null);
  const [memory, setMemory] = useState<MemoryData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setMemory(null);
    setError(null);
  }, [activeId]);

  // initial load + 5s poll while the run is live; memory() notes cross-run persistence
  useEffect(() => {
    if (!activeId) return;
    let stop = false;
    const load = () => {
      api.strategies(activeId)
        .then((d) => {
          if (!stop) {
            setData(d);
            setError(null);
          }
        })
        .catch((e) => {
          if (!stop) setError(e instanceof Error ? e.message : "Failed to load strategy stats");
        });
      api.memory()
        .then((d) => {
          if (!stop) setMemory(d);
        })
        .catch(() => {});
    };
    load();
    if (!running) return () => { stop = true; };
    const t = setInterval(load, 5000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [activeId, running]);

  const stats = data ?? [];
  const totals = useMemo(() => {
    const plays = stats.reduce((a, s) => a + s.plays, 0);
    const wins = stats.reduce((a, s) => a + s.wins, 0);
    const losses = stats.reduce((a, s) => a + s.losses, 0);
    const rewardSum = stats.reduce((a, s) => a + s.reward_sum, 0);
    return { plays, wins, losses, rewardSum, avg: plays > 0 ? rewardSum / plays : 0 };
  }, [stats]);

  const chartData = useMemo(
    () =>
      stats.map((s) => ({
        name: truncate(s.strategy, 20),
        full: s.strategy,
        avg: Number(s.avg_reward.toFixed(3)),
        plays: s.plays,
      })),
    [stats],
  );

  const favourite = stats.length ? stats.reduce((a, b) => (b.plays > a.plays ? b : a)) : null;
  const positive = stats.filter((s) => s.plays > 0);
  const bestPayoff = positive.length ? positive.reduce((a, b) => (b.avg_reward > a.avg_reward ? b : a)) : null;
  const unexplored = stats.filter((s) => s.plays === 0);

  const memUsed = memory?.timeline.filter((t) => t.memory_used).length ?? 0;
  const memTotal = memory?.timeline.length ?? 0;

  const noRuns = !runsLoading && runs.length === 0;
  const showSkeleton = (runsLoading && runs.length === 0) || (activeId != null && !data && !error);
  const isEmpty = data != null && stats.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Adaptive Strategy Analytics"
        subtitle="How the UCB1 bandit of the Strategist agent allocates effort across mutation strategies — learned only from verified, benchmarked improvements, with strategy memory persisting across night shifts."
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
          hint="Start a night-shift run — bandit statistics appear as soon as the first variants are benchmarked."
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
      ) : isEmpty ? (
        <EmptyState
          title="No strategy statistics yet"
          hint="The Strategist updates bandit statistics after each benchmark verdict — entries appear as soon as the first variants are scored."
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Total plays" value={totals.plays} sub="bandit arm pulls" />
            <StatCard label="Verified wins" value={totals.wins} accent="text-evolution" sub="produced verified improvements" />
            <StatCard label="Losses" value={totals.losses} accent="text-immune" sub="rejected or no improvement" />
            <StatCard
              label="Overall avg reward"
              value={totals.avg.toFixed(3)}
              accent={rewardColor(totals.avg) === "text-muted" ? "text-slate-100" : rewardColor(totals.avg)}
              sub="reward_sum / plays"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            {/* bandit payout charts */}
            <Card className="lg:col-span-2">
              <CardTitle
                right={
                  <span className="font-mono text-[11px] text-muted">{stats.length} strategies · sorted by reward</span>
                }
              >
                Bandit payout per strategy
              </CardTitle>
              <div className="grid gap-8 xl:grid-cols-2">
                <div>
                  <div className="mb-2 text-[11px] text-muted">average reward per play (emerald)</div>
                  <AvgRewardChart data={chartData} />
                </div>
                <div>
                  <div className="mb-2 text-[11px] text-muted">plays per strategy (slate)</div>
                  <PlaysChart data={chartData} />
                </div>
              </div>
            </Card>

            {/* exploration vs exploitation */}
            <Card>
              <CardTitle
                right={<BrainCircuit size={15} strokeWidth={1.8} className="text-intelligence" />}
              >
                Exploration vs exploitation
              </CardTitle>
              <div className="overflow-x-auto rounded-lg border border-line bg-[#0a1220] px-3.5 py-2.5 font-mono text-[11.5px] leading-relaxed text-evolution">
                UCB1(s) = reward_sum(s)/plays(s) + C · √( ln(total_plays) / plays(s) )
              </div>
              <div className="mt-3 space-y-2 text-[12px] leading-relaxed text-muted">
                <p>
                  <span className="font-medium text-slate-200">Exploit</span> — the observed average
                  reward. Strategies that keep producing verified, benchmarked improvements get
                  played more often.
                </p>
                <p>
                  <span className="font-medium text-slate-200">Explore</span> — a confidence bonus
                  that grows the rarer a strategy is, so unproven arms always keep a chance of being
                  sampled.
                </p>
              </div>

              <div className="mt-3.5 space-y-2">
                {favourite && favourite.plays > 0 && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-lab-2 px-3 py-2">
                    <span className="text-[11.5px] text-muted">Exploitation favourite</span>
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-mono text-[11.5px] text-slate-200" title={favourite.strategy}>
                        {truncate(favourite.strategy, 16)}
                      </span>
                      <Badge color="green" className="shrink-0">{favourite.plays} plays</Badge>
                    </span>
                  </div>
                )}
                {bestPayoff && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-lab-2 px-3 py-2">
                    <span className="text-[11.5px] text-muted">Best verified payoff</span>
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-mono text-[11.5px] text-slate-200" title={bestPayoff.strategy}>
                        {truncate(bestPayoff.strategy, 16)}
                      </span>
                      <Badge color="amber" className="shrink-0">avg {bestPayoff.avg_reward.toFixed(3)}</Badge>
                    </span>
                  </div>
                )}
                <div className="rounded-lg border border-line bg-lab-2 px-3 py-2.5">
                  <div className="mb-1.5 text-[11.5px] text-muted">Not yet explored (0 plays)</div>
                  {unexplored.length === 0 ? (
                    <div className="text-[12px] text-evolution">
                      Every strategy has been sampled at least once.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {unexplored.map((s) => (
                        <Badge key={s.strategy} color="purple">
                          {truncate(s.strategy, 18)}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          </div>

          {/* strategy table */}
          <Card>
            <CardTitle
              right={
                <span className="font-mono text-[11px] text-muted">
                  {totals.plays} total plays · {stats.length} strategies
                </span>
              }
            >
              Strategy breakdown
            </CardTitle>
            <div className="max-h-96 overflow-y-auto">
              <Table head={["strategy", "plays", "wins", "losses", "avg reward", "reward sum", "share", "last run"]}>
                {stats.map((s) => {
                  const pct = totals.plays > 0 ? (s.plays / totals.plays) * 100 : 0;
                  return (
                    <tr key={s.strategy} className="transition-colors hover:bg-lab-2/60">
                      <td className="px-3.5 py-2">
                        <span className="font-mono text-[11.5px] text-slate-200" title={s.strategy}>
                          {truncate(s.strategy, 24)}
                        </span>
                      </td>
                      <td className="px-3.5 py-2 font-mono text-[12px] text-slate-300">{s.plays}</td>
                      <td className="px-3.5 py-2 font-mono text-[12px] text-evolution">{s.wins}</td>
                      <td className="px-3.5 py-2 font-mono text-[12px] text-immune">{s.losses}</td>
                      <td className={`px-3.5 py-2 font-mono text-[12px] ${rewardColor(s.avg_reward)}`}>
                        {s.avg_reward.toFixed(3)}
                      </td>
                      <td className="px-3.5 py-2 font-mono text-[12px] text-slate-300">{s.reward_sum.toFixed(2)}</td>
                      <td className="px-3.5 py-2">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-800">
                            <div className="h-full rounded-full bg-verification" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="font-mono text-[11px] text-muted">{pct.toFixed(0)}%</span>
                        </div>
                      </td>
                      <td className="px-3.5 py-2">
                        {s.last_run_id ? (
                          <span className="font-mono text-[11px] text-slate-500" title={s.last_run_id}>
                            {truncate(s.last_run_id, 10)}
                          </span>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </Table>
            </div>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* cross-run strategy memory */}
            <Card>
              <CardTitle
                right={
                  <Badge color="slate">
                    <RefreshCw size={11} strokeWidth={1.8} /> cross-run
                  </Badge>
                }
              >
                Strategy memory
              </CardTitle>
              {!memory ? (
                <Skeleton lines={4} />
              ) : (
                <>
                  <p className="mb-3 text-[12px] leading-relaxed text-muted">
                    The bandit does not start from zero each night. Aggregated strategy statistics
                    persist in the database across runs — this run&apos;s numbers above are deltas on
                    top of them.
                  </p>
                  <div className="max-h-56 space-y-1.5 overflow-y-auto">
                    {memory.strategy_memory.slice(0, 10).map((m) => {
                      const avg = m.plays > 0 ? m.reward_sum / m.plays : null;
                      return (
                        <div
                          key={m.strategy}
                          className="flex items-center justify-between gap-2 rounded-lg border border-line bg-lab-2 px-3 py-2 text-[11.5px]"
                        >
                          <span className="truncate font-mono text-slate-300" title={m.strategy}>
                            {m.strategy}
                          </span>
                          <span className="shrink-0 font-mono text-muted">
                            {m.plays} plays · {m.wins} wins
                          </span>
                          <span className={`shrink-0 font-mono ${avg == null ? "text-slate-600" : rewardColor(avg)}`}>
                            {avg == null ? "—" : avg.toFixed(3)}
                          </span>
                        </div>
                      );
                    })}
                    {memory.strategy_memory.length === 0 && (
                      <div className="text-[12px] text-muted">
                        Strategy memory is empty — this is the first recorded run.
                      </div>
                    )}
                  </div>
                  <div className="mt-3 text-[11px] text-slate-600">
                    {memUsed} of {memTotal} recorded runs started with warm strategy memory.
                  </div>
                </>
              )}
            </Card>

            {/* honesty note */}
            <Card>
              <CardTitle>Self-evolution honesty</CardTitle>
              <div className="space-y-2.5 text-[12px] leading-relaxed text-muted">
                <p className="flex items-start gap-2">
                  <ShieldCheck size={14} strokeWidth={1.8} className="mt-0.5 shrink-0 text-evolution" />
                  <span>
                    Rewards come only from verified, benchmarked improvements — a strategy earns
                    payoff solely when its variants survive correctness, security and quality gates
                    and measurably beat the baseline.
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <ShieldCheck size={14} strokeWidth={1.8} className="mt-0.5 shrink-0 text-verification" />
                  <span>
                    The optimizer can never modify correctness, authorization or security policies.
                    Those checks are hard constraints outside the bandit&apos;s reach — no reward
                    structure can weaken them.
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <RefreshCw size={14} strokeWidth={1.8} className="mt-0.5 shrink-0 text-intelligence" />
                  <span>
                    Statistics persist across night shifts: strategy memory makes every new run start
                    warm instead of re-learning from scratch.
                  </span>
                </p>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
