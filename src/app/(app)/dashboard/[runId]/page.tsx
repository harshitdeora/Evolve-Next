"use client";
// Live Command Center — real-time metrics from the durable worker, SSE agent
// activity, run controls (pause/resume/stop/crash test), fitness chart.
import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  Activity, ChevronRight, Cpu, Database, GitMerge, Pause, Play,
  ShieldAlert, Square, Timer, Zap,
} from "lucide-react";
import {
  Badge, Button, Card, CardTitle, EmptyState, ErrorState, Mono, StatCard,
  statusBadgeColor,
} from "@/components/ui/kit";
import { api, fmtMs, timeAgo } from "@/lib/api";
import { useRun, useRunEvents } from "@/lib/runs";
import { AGENT_COLORS, type CandidateSummary } from "@/lib/types";
import dynamic from "next/dynamic";

const Chart = dynamic(() => import("@/components/charts/FitnessChart"), {
  ssr: false,
  loading: () => <div className="h-[240px] animate-pulse rounded-lg bg-slate-800/40" />,
});

export default function DashboardPage() {
  const params = useParams<{ runId: string }>();
  const runId = params?.runId ?? null;
  const { run, refresh } = useRun(runId, 1500);
  const { events, connected } = useRunEvents(runId);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<CandidateSummary[]>([]);

  // light candidates poll for the fitness chart
  useMemo(() => {
    if (!runId) return;
    let stop = false;
    const load = () =>
      api.candidates(runId).then((c) => !stop && setCandidates(c)).catch(() => {});
    load();
    const t = setInterval(load, 3000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [runId]);

  if (!runId) return <ErrorState message="No run id provided." />;
  if (!run) {
    return (
      <div className="space-y-4">
        <Skeleton />
      </div>
    );
  }

  const c = run.counters ?? {};
  const doControl = async (action: "pause" | "resume" | "stop" | "crash_test") => {
    setBusy(true);
    setActionError(null);
    try {
      await api.control(runId, action);
      refresh();
      if (action === "crash_test") {
        setActionError(null);
      }
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "control failed");
    } finally {
      setBusy(false);
    }
  };

  const running = run.status === "running";
  const elapsed = run.started_at
    ? ((run.finished_at ? new Date(run.finished_at).getTime() : Date.now())
       - new Date(run.started_at).getTime()) / 1000
    : 0;
  const durationMin = run.config?.duration_minutes ?? 0;
  const budgetPct = Math.min(100, (elapsed / Math.max(durationMin * 60, 1)) * 100);

  return (
    <div className="space-y-6">
      {/* header row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-semibold text-slate-100">Live Command Center</h1>
            <Badge color={statusBadgeColor(run.status)}>
              {running && <span className="h-1.5 w-1.5 rounded-full bg-evolution animate-pulse-dot" />}
              {run.status}
            </Badge>
            <Badge color={connected ? "green" : "slate"}>
              {connected ? "SSE live" : "polling"}
            </Badge>
          </div>
          <p className="mt-1.5 text-[13px] text-muted">
            <Mono>{run.repo_name}</Mono> @{run.branch} · snapshot{" "}
            <Mono>{run.commit_sha?.slice(0, 10) ?? "n/a"}</Mono> · worker{" "}
            {run.worker_pid ? <Mono>pid {run.worker_pid}</Mono> : "not attached"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {run.status === "running" && (
            <Button variant="default" disabled={busy} onClick={() => doControl("pause")}>
              <Pause size={14} /> Pause
            </Button>
          )}
          {(run.status === "paused" || run.status === "stopped" || run.status === "created") && (
            <Button variant="primary" disabled={busy} onClick={() => doControl("resume")}>
              <Play size={14} /> Resume
            </Button>
          )}
          {(running || run.status === "paused") && (
            <Button variant="danger" disabled={busy} onClick={() => doControl("stop")}>
              <Square size={14} /> Stop
            </Button>
          )}
          {running && (
            <Button
              variant="default"
              disabled={busy}
              onClick={() => doControl("crash_test")}
              title="SIGKILL the worker to demonstrate genuine crash recovery from durable checkpoints"
            >
              <ShieldAlert size={14} /> Crash test
            </Button>
          )}
          <Link href={`/laboratory?run=${runId}`}>
            <Button variant="default">
              Evolution Lab <ChevronRight size={14} />
            </Button>
          </Link>
        </div>
      </div>
      {actionError && <ErrorState message={actionError} />}

      {/* budget bar */}
      <div className="rounded-xl border border-line bg-lab px-5 py-3.5">
        <div className="flex items-center justify-between text-[11px] text-muted">
          <span className="flex items-center gap-1.5">
            <Timer size={13} /> execution budget · {Math.floor(elapsed / 60)}m {Math.floor(elapsed % 60)}s elapsed
            of {durationMin}m
          </span>
          <span className="font-mono">{budgetPct.toFixed(0)}%</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-verification to-evolution transition-all"
            style={{ width: `${budgetPct}%` }}
          />
        </div>
      </div>

      {/* metric cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <StatCard label="Elapsed" value={`${Math.floor(elapsed / 60)}m`} sub={run.started_at ? `started ${timeAgo(run.started_at)}` : "—"} />
        <StatCard label="Generation" value={run.generation} sub={`phase: ${run.phase}`} accent="text-verification" pulse={running} />
        <StatCard label="Variants" value={c.variants ?? 0} sub="candidates generated" />
        <StatCard label="Verified" value={c.verified_count ?? candidates.filter((x) => x.status === "verified").length} accent="text-evolution" sub="survived verification" />
        <StatCard label="Rejected" value={c.rejected_count ?? candidates.filter((x) => x.status === "rejected").length} accent="text-immune" sub="with evidence" />
        <StatCard label="Crossovers" value={c.crossovers ?? 0} accent="text-intelligence" sub="multi-parent offspring" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* fitness chart */}
        <Card className="lg:col-span-2">
          <CardTitle right={<span className="text-[11px] text-muted">best verified median time per generation</span>}>
            Evolutionary fitness
          </CardTitle>
          <FitnessFromCandidates candidates={candidates} baseline={run.baseline} />
        </Card>

        {/* worker + resources */}
        <Card>
          <CardTitle>Worker & durability</CardTitle>
          <div className="space-y-3 text-[12.5px]">
            <Row icon={<Cpu size={14} className="text-evolution" />} label="worker process"
              value={run.worker_pid ? `pid ${run.worker_pid}` : "not attached"} />
            <Row icon={<Zap size={14} className="text-amber-400" />} label="heartbeat"
              value={run.heartbeat_at ? `${timeAgo(run.heartbeat_at)} (${run.heartbeat_at.slice(11, 19)}Z)` : "—"} />
            <Row icon={<Database size={14} className="text-verification" />} label="checkpoints"
              value="persisted per generation (SQLite WAL)" />
            <Row icon={<Activity size={14} className="text-intelligence" />} label="sandbox"
              value="subprocess + rlimits (CPU/mem/proc)" />
            <div className="rounded-lg border border-line bg-lab-2 px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">
              The run executes in a detached durable worker process. Closing this browser
              tab never stops it — refresh or reopen at any time; the watchdog recovers
              crashed workers from durable checkpoints automatically.
            </div>
          </div>
        </Card>
      </div>

      {/* activity feed */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle right={<span className="flex items-center gap-1.5 text-[11px] text-muted">
            <span className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-evolution animate-pulse-dot" : "bg-slate-600"}`} />
            {connected ? "streaming" : "reconnecting"}
          </span>}>
            Live agent activity
          </CardTitle>
          <div className="max-h-[420px] space-y-1 overflow-y-auto pr-1">
            {events.length === 0 && (
              <EmptyState title="Waiting for agent events…" hint="Events stream over SSE the moment the worker starts discovering, mutating and verifying." />
            )}
            {[...events].reverse().map((e) => (
              <div key={e.id} className="flex items-start gap-2.5 rounded-lg px-2.5 py-1.5 hover:bg-lab-2">
                <span
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ background: AGENT_COLORS[e.agent] ?? "#64748b" }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[11.5px] font-semibold" style={{ color: AGENT_COLORS[e.agent] ?? "#94a3b8" }}>
                      {e.agent}
                    </span>
                    <span className="font-mono text-[10.5px] text-slate-500">{e.ts.slice(11, 19)}</span>
                    <span className="font-mono text-[11px] text-slate-400">{e.type}</span>
                  </div>
                  <div className="truncate text-[11.5px] text-muted">
                    {summarizeEvent(e.type, e.payload)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* optimization target + validation progress */}
        <div className="space-y-4">
          <Card>
            <CardTitle>Current optimisation target</CardTitle>
            <CurrentTarget candidates={candidates} events={events} />
          </Card>
          <Card>
            <CardTitle>Candidate validation progress</CardTitle>
            <div className="space-y-2">
              {candidates.slice(-8).reverse().map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-lab-2 px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate font-mono text-[11px] text-slate-300">{c.target}</div>
                    <div className="truncate text-[10.5px] text-muted">{c.strategy}</div>
                  </div>
                  <Badge color={statusBadgeColor(c.status)}>{c.status}</Badge>
                </div>
              ))}
              {candidates.length === 0 && <div className="text-[12px] text-muted">No candidates yet.</div>}
            </div>
          </Card>
        </div>
      </div>

      {/* counterexample banner */}
      {c.counterexamples > 0 && (
        <Link href={`/immune?run=${runId}`} className="block">
          <div className="flex items-center justify-between rounded-xl border border-immune/30 bg-immune/5 px-5 py-3.5 transition-colors hover:border-immune/60">
            <div className="flex items-center gap-3">
              <ShieldAlert size={17} className="text-immune" />
              <span className="text-[13px] text-slate-200">
                <Mono>{c.counterexamples}</Mono> counterexample(s) stored in immune memory —
                incorrect candidates were rejected with executable evidence
              </span>
            </div>
            <ChevronRight size={15} className="text-muted" />
          </div>
        </Link>
      )}
    </div>
  );
}

function Row({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-lab-2 px-3.5 py-2.5">
      <span className="flex items-center gap-2 text-muted">{icon}{label}</span>
      <span className="font-mono text-[11.5px] text-slate-300">{value}</span>
    </div>
  );
}

function summarizeEvent(type: string, payload: Record<string, unknown>): string {
  const p = payload ?? {};
  switch (type) {
    case "targets_discovered":
      return `${p.count} targets discovered, ${p.transformable} transformable`;
    case "baseline":
      return `${p.target}: median ${Number(p.median_ms).toFixed(2)} ms, peak ${Number(p.peak_mem_kb).toFixed(0)} KB`;
    case "variant_created":
      return `${p.target} · ${p.strategy} (${p.kind}) → ${p.island}`;
    case "offspring_created":
      return `${p.target} crossover ← ${Array.isArray(p.parents) ? p.parents.join(" + ") : ""}`;
    case "crossover_conflict":
      return `incompatible patch sets — ${String(p.detail).slice(0, 80)}`;
    case "candidate_rejected":
      return `${p.target} · ${p.strategy}: ${p.kind}${p.input != null ? ` on ${JSON.stringify(p.input).slice(0, 60)}` : ""}`;
    case "behavioural_pass":
      return `${p.target}: ${p.cases} differential cases + ${p.property_examples ?? 0} property examples`;
    case "regression_pass":
      return `repository test suite passed`;
    case "benchmark_result":
      return `${p.target}: ${Number(p.baseline_ms).toFixed(2)} → ${Number(p.candidate_ms).toFixed(2)} ms (${p.speedup}×)`;
    case "formal_equivalence":
      return `${p.target}: ${p.status}`;
    case "pareto_front":
      return `${p.island}: front ${Array.isArray(p.front) ? (p.front as string[]).length : 0}/${p.population}`;
    case "migration":
      return `${String(p.variant ?? "").slice(0, 14)} migrated ${p.from} → ${p.to}`;
    case "generation_complete":
      return `${p.new_variants} new variants, ${p.survivors} survivors, ${p.duration_s}s`;
    case "memory_retrieved":
      return `strategy memory: ${p.strategies} entries`;
    case "immune_memory_retrieved":
      return `immune memory: ${p.counterexamples} counterexamples`;
    case "recovery":
      return String(p.message ?? "checkpoint restored");
    case "crash_simulated":
      return String(p.message ?? "");
    case "worker_recovering":
      return String(p.message ?? "");
    case "workload_result":
      return `${p.target}: scaling slope ${p.scaling_slope}`;
    case "final_selection":
      return `selected ${(p.id as string ?? "").slice(0, 16)} for ${p.target}`;
    case "run_completed":
      return `outcome: ${p.outcome}`;
    case "strategy_update":
      return `bandit rewards updated for ${p.detail ? Object.keys(p.detail).length : 0} strategies`;
    case "duplicate_suppressed":
      return `${p.target} · ${p.strategy}: identical genome already exists`;
    case "formal_pair_counterexample":
      return `pair check found counterexample ${JSON.stringify(p.counterexample)}`;
    default:
      return String(p.message ?? p.detail ?? (p.phase ? `phase: ${p.phase}` : ""));
  }
}

function CurrentTarget({ candidates, events }: { candidates: CandidateSummary[]; events: { type: string; payload: Record<string, unknown> }[] }) {
  const lastGen = events.findLast((e) => e.type === "generation_start");
  const recent = [...candidates].reverse().find((c) => c.status === "pending" || c.status === "testing");
  if (recent) {
    return (
      <div className="rounded-lg border border-verification/30 bg-verification/5 px-3.5 py-3">
        <div className="font-mono text-[13px] text-verification">{recent.target}</div>
        <div className="mt-1 text-[11.5px] text-muted">{recent.strategy} · island {recent.island} · gen {recent.generation}</div>
      </div>
    );
  }
  if (lastGen) {
    return (
      <div className="rounded-lg border border-line bg-lab-2 px-3.5 py-3 text-[12px] text-muted">
        generation {String(lastGen.payload.generation)} started — Architect selecting targets
      </div>
    );
  }
  return <div className="text-[12px] text-muted">No target selected yet.</div>;
}

function FitnessFromCandidates({
  candidates,
  baseline,
}: {
  candidates: CandidateSummary[];
  baseline: Record<string, { median_ms: number }>;
}) {
  const byGen = new Map<number, number>();
  for (const c of candidates) {
    if ((c.status === "verified" || c.status === "extinct") && c.time_ms != null) {
      const best = Math.min(byGen.get(c.generation) ?? Infinity, c.time_ms);
      byGen.set(c.generation, best);
    }
  }
  const gens = [...byGen.keys()].sort((a, b) => a - b);
  if (gens.length === 0 && Object.keys(baseline ?? {}).length === 0) {
    return <EmptyState title="Fitness data appears as generations complete" hint="Each generation's best verified median time is plotted here." />;
  }
  const base = Math.min(...Object.values(baseline ?? {}).map((b) => b.median_ms).filter(Boolean), Infinity);
  const data = [
    ...(gens.length ? [] : []),
    ...gens.map((g) => ({ gen: `g${g}`, best_ms: byGen.get(g) ?? 0 })),
  ];
  if (data.length === 0) {
    return <EmptyState title="Fitness data appears as generations complete" />;
  }
  return <Chart data={data} baselineMs={Number.isFinite(base) ? base : null} />;
}

function Skeleton() {
  return (
    <div className="space-y-3">
      <div className="h-8 w-72 animate-pulse rounded bg-slate-800/70" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-[86px] animate-pulse rounded-xl bg-lab" />
        ))}
      </div>
      <div className="h-[280px] animate-pulse rounded-xl bg-lab" />
    </div>
  );
}
