"use client";
// Parallel Universes — the five-island population model. Each universe evolves
// its own population; verified candidates migrate and cross-universe crossover
// mixes parents from different populations.
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeftRight, Dna, HardDrive, Layers, ShieldCheck, TrendingUp,
  Wrench, Zap, type LucideIcon,
} from "lucide-react";
import {
  Badge, Button, Card, EmptyState, ErrorState, Mono, PageHeader, Select,
  Skeleton, statusBadgeColor,
} from "@/components/ui/kit";
import { api, fmtKb, fmtMs } from "@/lib/api";
import { useActiveRun, useRun } from "@/lib/runs";
import type { CandidateSummary, Universe } from "@/lib/types";

const UNIVERSE_META: Record<string, { icon: LucideIcon; color: string }> = {
  performance: { icon: Zap, color: "#3b82f6" },
  memory: { icon: HardDrive, color: "#10b981" },
  reliability: { icon: ShieldCheck, color: "#ef4444" },
  maintainability: { icon: Wrench, color: "#8b5cf6" },
  scalability: { icon: TrendingUp, color: "#f59e0b" },
};
const FALLBACK_META: { icon: LucideIcon; color: string } = { icon: Layers, color: "#64748b" };

export default function UniversesPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <UniversesInner />
    </Suspense>
  );
}

function UniversesInner() {
  const searchParams = useSearchParams();
  const runParam = searchParams?.get("run") ?? null;
  const appliedParam = useRef(false);
  const { activeId, setActive, runs, loading: runsLoading } = useActiveRun();
  const { run } = useRun(activeId, 3000);
  const running = run?.status === "running";

  // ?run=<id> — adopt the linked run on first mount
  useEffect(() => {
    if (appliedParam.current || !runParam) return;
    appliedParam.current = true;
    setActive(runParam);
  }, [runParam, setActive]);

  // universes + candidate census — polled every 4s while the run executes
  const [universes, setUniverses] = useState<Universe[] | null>(null);
  const [candidates, setCandidates] = useState<CandidateSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!activeId) return;
    Promise.all([api.universes(activeId), api.candidates(activeId)])
      .then(([u, c]) => { setUniverses(u); setCandidates(c); setError(null); })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load universes."))
      .finally(() => setLoading(false));
  }, [activeId]);

  useEffect(() => {
    if (!activeId) return;
    setUniverses(null);
    setCandidates([]);
    setLoading(true);
    setError(null);
    load();
    if (!running) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [activeId, running, load]);

  if (runs.length === 0 && !runsLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Parallel Universes" subtitle="Five island populations evolve the same repository under different optimisation pressures — migrations and cross-universe crossover keep the gene pools connected." />
        <EmptyState
          title="No runs in the engine yet"
          hint="Start a Night Shift and the engine will spawn one universe per optimisation focus: performance, memory, reliability, maintainability and scalability."
          action={
            <Link href="/connect">
              <Button variant="primary"><Dna size={14} /> Start a Night Shift</Button>
            </Link>
          }
        />
      </div>
    );
  }

  if (!activeId) return <PageSkeleton />;

  const totalMigrants = (universes ?? []).reduce((acc, u) => acc + u.migrants_in, 0);
  const crossoverCount = candidates.filter((c) => c.strategy_kind === "crossover").length;
  const totalVerified = (universes ?? []).reduce((acc, u) => acc + u.verified, 0);
  const totalPopulation = (universes ?? []).reduce((acc, u) => acc + u.population_size, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Parallel Universes"
        subtitle="Five island populations evolve the same repository under different optimisation pressures — migrations and cross-universe crossover keep the gene pools connected."
        actions={
          <>
            {runs.length > 0 && (
              <Select
                value={activeId ?? ""}
                onChange={setActive}
                options={runs.map((r) => ({
                  value: r.run_id,
                  label: `${r.repo_name} · ${r.run_id.slice(0, 10)} · ${r.status}`,
                }))}
                className="max-w-[300px]"
              />
            )}
            {run && (
              <Badge color={statusBadgeColor(run.status)}>
                {run.status === "running" && <span className="h-1.5 w-1.5 rounded-full bg-evolution animate-pulse-dot" />}
                {run.status}
              </Badge>
            )}
          </>
        }
      />

      {error && <ErrorState message={error} />}

      {/* migration / crossover explanation strip */}
      {universes && universes.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-lab px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <ArrowLeftRight size={17} className="mt-0.5 shrink-0 text-intelligence" />
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-slate-200">
                Cross-universe migration &amp; crossover
              </div>
              <div className="mt-1 max-w-2xl text-[12px] leading-relaxed text-muted">
                Verified candidates migrate between neighbouring universes every 2 generations;
                cross-universe crossover combines parents from different populations, so strong
                genes spread across all islands instead of staying trapped in one niche.
              </div>
            </div>
          </div>
          <div className="flex gap-3">
            <div className="rounded-lg border border-line bg-lab-2 px-4 py-2.5 text-center">
              <div className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-slate-600">
                migrants in · total
              </div>
              <div className="mt-1 font-mono text-[17px] font-semibold text-verification">
                {totalMigrants}
              </div>
            </div>
            <div className="rounded-lg border border-line bg-lab-2 px-4 py-2.5 text-center">
              <div className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-slate-600">
                crossover offspring
              </div>
              <div className="mt-1 font-mono text-[17px] font-semibold text-intelligence">
                {crossoverCount}
              </div>
            </div>
          </div>
        </div>
      )}

      {loading && !universes ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Card key={i}><Skeleton lines={6} /></Card>
          ))}
        </div>
      ) : universes && universes.length === 0 ? (
        <EmptyState
          title={running ? "Universes initialise when the evolution phase starts" : "No universes recorded for this run"}
          hint="During discovery and baseline phases the engine measures the original code; the five island populations are spawned right after."
        />
      ) : universes && universes.length > 0 ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-muted">
            <span>{running && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-evolution animate-pulse-dot" />}{running ? "live · poll 4s" : "final state"}</span>
            <span>5 universes</span>
            <span>population {totalPopulation}</span>
            <span>verified {totalVerified}</span>
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {universes.map((u) => (
              <UniverseCard key={u.key} universe={u} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function UniverseCard({ universe: u }: { universe: Universe }) {
  const meta = UNIVERSE_META[u.key] ?? FALLBACK_META;
  const Icon = meta.icon;

  return (
    <Card padded={false} className="overflow-hidden">
      <div className="h-0.5 w-full" style={{ background: meta.color }} />
      <div className="p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Icon size={15} strokeWidth={1.8} style={{ color: meta.color }} />
            <Mono className="truncate text-[12px] font-semibold text-slate-100">{u.key}</Mono>
          </div>
          <Badge color={statusBadgeColor(u.status)}>{u.status}</Badge>
        </div>
        <div className="mt-1 text-[11.5px] leading-snug text-muted">{u.focus}</div>

        <div className="mt-3 flex items-end justify-between gap-3">
          <div>
            <div className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-slate-600">
              generation
            </div>
            <div className="mt-1 font-mono text-[30px] font-semibold leading-none" style={{ color: meta.color }}>
              {u.generation}
            </div>
          </div>
          <div className="text-right text-[11px] text-muted">
            <div>population <Mono className="text-slate-200">{u.population_size}</Mono></div>
            <div className="mt-0.5">verified <Mono className="text-evolution">{u.verified}</Mono></div>
          </div>
        </div>

        <div className="mt-3 rounded-lg border border-line bg-lab-2 px-3 py-2.5">
          <div className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-slate-600">
            best candidate
          </div>
          {u.best ? (
            <>
              <div className="mt-1 truncate text-[12px] text-slate-200" title={u.best.strategy}>
                {u.best.strategy}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px]">
                <span className="text-evolution">{fmtMs(u.best.time_ms)}</span>
                <span className="text-muted">{fmtKb(u.best.mem_kb)}</span>
                <span className="text-slate-600">{u.best.id.slice(0, 10)}</span>
              </div>
            </>
          ) : (
            <div className="mt-1 text-[11.5px] text-slate-500">no verified candidate yet</div>
          )}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-line bg-lab-2 px-3 py-2">
            <div className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-slate-600">
              migrants in
            </div>
            <div className="mt-0.5 font-mono text-[15px] text-verification">{u.migrants_in}</div>
          </div>
          <div className="rounded-lg border border-line bg-lab-2 px-3 py-2">
            <div className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-slate-600">
              crossovers
            </div>
            <div className="mt-0.5 font-mono text-[15px] text-intelligence">{u.crossovers}</div>
          </div>
        </div>
      </div>
    </Card>
  );
}

function PageSkeleton() {
  return (
    <div className="space-y-4">
      <div className="h-8 w-72 animate-pulse rounded bg-slate-800/70" />
      <div className="h-24 animate-pulse rounded-xl bg-lab" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-64 animate-pulse rounded-xl bg-lab" />
        ))}
      </div>
    </div>
  );
}
