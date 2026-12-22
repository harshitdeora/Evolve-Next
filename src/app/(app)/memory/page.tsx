"use client";
// Evolutionary Memory — cross-run knowledge base. Every night shift deposits
// runs, strategy rewards and counterexamples that later runs inherit.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BrainCircuit, Dna, History, RefreshCw, Search, ShieldAlert } from "lucide-react";
import {
  Badge, Button, Card, CardTitle, EmptyState, ErrorState, Skeleton, StatCard,
  statusBadgeColor, Table,
} from "@/components/ui/kit";
import { api, timeAgo } from "@/lib/api";
import type { MemoryData } from "@/lib/types";

export default function MemoryPage() {
  const [data, setData] = useState<MemoryData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  const load = useCallback(() => {
    api.memory()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load evolutionary memory"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load]);

  const q = query.trim().toLowerCase();

  const filteredRuns = useMemo(() => {
    if (!data) return [];
    if (!q) return data.runs;
    return data.runs.filter(
      (r) =>
        r.run_id.toLowerCase().includes(q) ||
        r.repo.toLowerCase().includes(q) ||
        (r.outcome ?? "").toLowerCase().includes(q)
    );
  }, [data, q]);

  const filteredImmune = useMemo(() => {
    if (!data) return [];
    if (!q) return data.immune_memory;
    return data.immune_memory.filter(
      (m) => m.target.toLowerCase().includes(q) || m.property.toLowerCase().includes(q)
    );
  }, [data, q]);

  const filteredStrategies = useMemo(() => {
    if (!data) return [];
    if (!q) return data.strategy_memory;
    return data.strategy_memory.filter((s) => s.strategy.toLowerCase().includes(q));
  }, [data, q]);

  const timeline = useMemo(
    () => (data ? [...data.timeline].sort((a, b) => a.created_at.localeCompare(b.created_at)) : []),
    [data]
  );

  const reusedCount = useMemo(() => timeline.filter((t) => t.memory_used).length, [timeline]);

  if (error) {
    return (
      <div className="space-y-4">
        <PageHeading actions={<Button variant="default" onClick={load}><RefreshCw size={14} /> Refresh</Button>} />
        <ErrorState message={error} />
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <PageHeading />
        <div className="h-[86px] animate-pulse rounded-xl bg-lab" />
        <Skeleton lines={6} />
        <Skeleton lines={4} />
      </div>
    );
  }

  if (!data) return <ErrorState message="Memory data unavailable." />;

  const noRuns = data.runs.length === 0;

  return (
    <div className="space-y-6">
      <PageHeading
        actions={
          <>
            <span className="hidden text-[11px] text-slate-600 sm:block">auto-polls every 10s</span>
            <Button variant="default" onClick={load} title="Reload cross-run memory now">
              <RefreshCw size={14} /> Refresh
            </Button>
          </>
        }
      />

      {/* stat cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Runs recorded" value={data.runs.length} sub="night shifts in database" />
        <StatCard
          label="Immune memory"
          value={data.immune_memory.length}
          sub="counterexamples carried across runs"
          accent="text-immune"
        />
        <StatCard
          label="Strategies tracked"
          value={data.strategy_memory.length}
          sub="bandit rewards persist between shifts"
          accent="text-verification"
        />
        <StatCard
          label="Runs reusing memory"
          value={reusedCount}
          sub="timeline entries with memory_used"
          accent="text-intelligence"
        />
      </div>

      {noRuns && (
        <EmptyState
          title="No runs recorded yet"
          hint="Evolutionary memory builds up across night shifts — connect a repository and run your first shift to seed the knowledge base."
          action={
            <Link href="/connect">
              <Button variant="primary"><Dna size={14} /> Connect a repository</Button>
            </Link>
          }
        />
      )}

      {!noRuns && (
        <>
          {/* evolutionary lineage timeline */}
          <Card>
            <CardTitle
              right={
                <span className="flex items-center gap-1.5 text-[11px] text-muted">
                  <History size={12} />
                  prior experiments influence later runs · purple chip = reused stored memory
                </span>
              }
            >
              Evolutionary lineage
            </CardTitle>
            {timeline.length === 0 ? (
              <div className="rounded-lg border border-line bg-lab-2 px-4 py-3 text-[12.5px] text-muted">
                No timeline entries recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto pb-1">
                <div className="flex min-w-max items-stretch pt-1">
                  {timeline.map((t, i) => (
                    <div key={t.run_id} className="flex min-w-[150px] max-w-[230px] flex-1 flex-col">
                      {/* connecting line + outcome dot */}
                      <div className="flex w-full items-center">
                        <div className={`h-px flex-1 ${i === 0 ? "bg-transparent" : "bg-line"}`} />
                        <span
                          title={t.outcome ?? "in progress"}
                          className={`mx-1 h-3 w-3 shrink-0 rounded-full border-2 ${dotClass(t.outcome)}`}
                        />
                        <div className={`h-px flex-1 ${i === timeline.length - 1 ? "bg-transparent" : "bg-line"}`} />
                      </div>
                      <div className="mt-2 flex flex-col items-center gap-1 px-1 text-center">
                        <span
                          className="font-mono text-[10.5px] text-slate-300"
                          title={t.run_id}
                        >
                          {t.run_id.slice(0, 8)}
                        </span>
                        <span className="max-w-full truncate text-[10px] text-slate-600" title={t.repo}>
                          {t.repo}
                        </span>
                        {t.memory_used && <Badge color="purple" className="mt-0.5">reused memory</Badge>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>

          {/* search toolbar */}
          <div className="relative max-w-xl">
            <Search size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by repo, run id, outcome — or immune memory by target / property…"
              className="w-full rounded-lg border border-line bg-lab-2 px-3.5 py-2.5 pl-9 text-[13px] text-slate-200 placeholder:text-slate-600 outline-none focus:border-verification"
            />
          </div>

          {/* previous night shifts */}
          <Card>
            <CardTitle
              right={
                <span className="font-mono text-[11px] text-muted">
                  {filteredRuns.length}/{data.runs.length} runs
                </span>
              }
            >
              Previous night shifts
            </CardTitle>
            <Table head={["Run id", "Repo", "Status", "Outcome", "Generation", "Verified", "Rejected", "Created"]}>
              {filteredRuns.map((r) => (
                <tr key={r.run_id} className="transition-colors hover:bg-lab-2/60">
                  <td className="max-w-[130px] truncate px-3.5 py-2.5 font-mono text-[11.5px] text-slate-300" title={r.run_id}>
                    {r.run_id}
                  </td>
                  <td className="max-w-[180px] truncate px-3.5 py-2.5 text-slate-300" title={r.repo}>
                    {r.repo}
                  </td>
                  <td className="px-3.5 py-2.5">
                    <Badge color={statusBadgeColor(r.status)}>{r.status}</Badge>
                  </td>
                  <td className="px-3.5 py-2.5">
                    {r.outcome ? (
                      <Badge color={statusBadgeColor(r.outcome)}>{r.outcome}</Badge>
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-[12px] text-slate-300">{r.generation}</td>
                  <td className="px-3.5 py-2.5 font-mono text-[12px] text-evolution">{r.verified}</td>
                  <td className="px-3.5 py-2.5 font-mono text-[12px] text-immune">{r.rejected}</td>
                  <td className="whitespace-nowrap px-3.5 py-2.5 text-[11.5px] text-muted">{timeAgo(r.created_at)}</td>
                </tr>
              ))}
              {filteredRuns.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3.5 py-6 text-center text-[12.5px] text-muted">
                    No runs match “{query}”.
                  </td>
                </tr>
              )}
            </Table>
          </Card>

          {/* learned optimization patterns */}
          <Card>
            <CardTitle
              right={
                <span className="flex items-center gap-1.5 text-[11px] text-muted">
                  <BrainCircuit size={12} />
                  persist across night shifts
                </span>
              }
            >
              Learned optimization patterns
            </CardTitle>
            <p className="mb-3 text-[12px] leading-relaxed text-muted">
              Strategy bandit rewards accumulate across runs — new shifts start from this prior instead of
              exploring blind, so strategies that verified well historically get played more often.
            </p>
            <Table head={["Strategy", "Plays", "Wins", "Losses", "Reward sum", "Win rate"]}>
              {filteredStrategies.map((s) => {
                const winRate = s.plays > 0 ? Math.round((s.wins / s.plays) * 100) : 0;
                return (
                  <tr key={s.strategy} className="transition-colors hover:bg-lab-2/60">
                    <td className="max-w-[320px] truncate px-3.5 py-2.5 font-mono text-[11.5px] text-slate-300" title={s.strategy}>
                      {s.strategy}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[12px] text-slate-300">{s.plays}</td>
                    <td className="px-3.5 py-2.5 font-mono text-[12px] text-evolution">{s.wins}</td>
                    <td className="px-3.5 py-2.5 font-mono text-[12px] text-immune">{s.losses}</td>
                    <td className="px-3.5 py-2.5 font-mono text-[12px] text-verification">{formatReward(s.reward_sum)}</td>
                    <td className="px-3.5 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="h-1 w-16 overflow-hidden rounded-full bg-slate-800">
                          <div className="h-full rounded-full bg-evolution" style={{ width: `${winRate}%` }} />
                        </div>
                        <span className="font-mono text-[11px] text-muted">{winRate}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredStrategies.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3.5 py-6 text-center text-[12.5px] text-muted">
                    No strategies recorded{query ? ` matching “${query}”` : " yet"}.
                  </td>
                </tr>
              )}
            </Table>
          </Card>

          {/* immune memory */}
          <Card>
            <CardTitle
              right={
                <span className="flex items-center gap-1.5 text-[11px] text-muted">
                  <ShieldAlert size={12} className="text-immune" />
                  {data.immune_memory.length} stored
                </span>
              }
            >
              Stored counterexamples (immune memory)
            </CardTitle>
            <Table head={["Id", "Target", "Repo", "Source", "Property", "Input"]}>
              {filteredImmune.map((m) => (
                <tr key={m.id} className="transition-colors hover:bg-lab-2/60">
                  <td className="px-3.5 py-2.5 font-mono text-[12px] text-slate-400">#{m.id}</td>
                  <td className="max-w-[200px] truncate px-3.5 py-2.5 font-mono text-[11.5px] text-slate-300" title={m.target}>
                    {m.target}
                  </td>
                  <td className="max-w-[160px] truncate px-3.5 py-2.5 text-[12px] text-muted" title={m.repo}>
                    {m.repo}
                  </td>
                  <td className="px-3.5 py-2.5">
                    <Badge color={m.source === "adversary" ? "red" : m.source === "memory" ? "purple" : "blue"}>
                      {m.source}
                    </Badge>
                  </td>
                  <td className="max-w-[200px] truncate px-3.5 py-2.5 text-[12px] text-slate-300" title={m.property}>
                    {m.property}
                  </td>
                  <td
                    className="max-w-[240px] truncate px-3.5 py-2.5 font-mono text-[11px] text-slate-400"
                    title={JSON.stringify(m.input)}
                  >
                    {JSON.stringify(m.input)}
                  </td>
                </tr>
              ))}
              {filteredImmune.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3.5 py-6 text-center text-[12.5px] text-muted">
                    No counterexamples stored{query ? ` matching “${query}”` : " yet"} — the Adversary deposits
                    evidence here so the same bug can never fool a later shift twice.
                  </td>
                </tr>
              )}
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}

function PageHeading({ actions }: { actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-100">Evolutionary Memory</h1>
        <p className="mt-1.5 max-w-3xl text-[13px] leading-relaxed text-muted">
          Cross-run knowledge base — every night shift deposits strategies, counterexamples and lessons
          that later runs inherit. Nothing learned is ever thrown away.
        </p>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

function dotClass(outcome: string | null): string {
  if (outcome === "improvement_verified") return "border-evolution bg-evolution ring-4 ring-evolution/10";
  if (outcome === "failed") return "border-immune bg-immune ring-4 ring-immune/10";
  if (outcome === "incomplete") return "border-amber-500 bg-amber-500 ring-4 ring-amber-500/10";
  if (outcome === "no_valid_improvement") return "border-slate-500 bg-slate-500 ring-4 ring-slate-500/10";
  // still running / unknown outcome — violet pulse
  return "border-intelligence bg-intelligence ring-4 ring-intelligence/10 animate-pulse-dot";
}

function formatReward(v: number): string {
  if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(1)}k`;
  return v.toFixed(2);
}
