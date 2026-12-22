"use client";
// Evolution Laboratory — Evolution Time Machine.
// Left: full lineage graph (one column per generation). Right: candidate
// inspector with diff, verification evidence, benchmarks, ancestry, quality.
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowDown, Dna, RefreshCw, X } from "lucide-react";
import {
  Badge, Button, Card, CardTitle, DiffView, EmptyState, ErrorState, Mono,
  PageHeader, Select, Skeleton, statusBadgeColor, Tabs,
} from "@/components/ui/kit";
import EvoGraph from "@/components/EvoGraph";
import { api, fmtKb, fmtMs, fmtSpeedup } from "@/lib/api";
import { useActiveRun, useRun } from "@/lib/runs";
import type { CandidateDetail, GraphData, RunDetail } from "@/lib/types";

const STATUS_LEGEND: { label: string; color: string }[] = [
  { label: "baseline", color: "#64748b" },
  { label: "pending/testing", color: "#8b5cf6" },
  { label: "verified", color: "#10b981" },
  { label: "rejected", color: "#ef4444" },
  { label: "extinct", color: "#475569" },
  { label: "selected", color: "#10b981" },
];

export default function LaboratoryPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LaboratoryInner />
    </Suspense>
  );
}

function LaboratoryInner() {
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

  // lineage graph — polled every 4s while the run is executing
  const [graph, setGraph] = useState<GraphData | null>(null);
  const [graphLoading, setGraphLoading] = useState(true);
  const [graphError, setGraphError] = useState<string | null>(null);

  const loadGraph = useCallback(() => {
    if (!activeId) return;
    api.graph(activeId)
      .then((g) => { setGraph(g); setGraphError(null); })
      .catch((e) => setGraphError(e instanceof Error ? e.message : "Failed to load lineage graph."))
      .finally(() => setGraphLoading(false));
  }, [activeId]);

  useEffect(() => {
    if (!activeId) return;
    setGraph(null);
    setGraphLoading(true);
    setGraphError(null);
    loadGraph();
    if (!running) return;
    const t = setInterval(loadGraph, 4000);
    return () => clearInterval(t);
  }, [activeId, running, loadGraph]);

  // candidate inspector
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CandidateDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const selectCandidate = useCallback((id: string) => {
    if (!activeId) return;
    setSelectedId(id);
    setDetailLoading(true);
    setDetailError(null);
    api.candidate(activeId, id)
      .then((d) => { setDetail(d); setDetailError(null); })
      .catch((e) => { setDetail(null); setDetailError(e instanceof Error ? e.message : "Failed to load candidate."); })
      .finally(() => setDetailLoading(false));
  }, [activeId]);

  const clearSelection = useCallback(() => {
    setSelectedId(null);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(false);
  }, []);

  if (runs.length === 0 && !runsLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Evolution Laboratory" subtitle="Evolution Time Machine — every mutation and crossover laid out generation by generation, with the full dossier of each candidate one click away." />
        <EmptyState
          title="No runs in the engine yet"
          hint="Start a Night Shift to discover targets, mutate them, verify offspring and build the lineage you can inspect here."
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

  const baselineOnly = !!graph && graph.nodes.every((n) => n.id === "baseline");
  const maxGen = graph ? Math.max(0, ...graph.nodes.map((n) => n.generation)) : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Evolution Laboratory"
        subtitle="Evolution Time Machine — every mutation and crossover laid out generation by generation, with the full dossier of each candidate one click away."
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
            <Button variant="default" onClick={loadGraph} title="Refresh lineage graph">
              <RefreshCw size={14} />
            </Button>
          </>
        }
      />

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        {/* lineage graph */}
        <Card padded={false} className="min-w-0 flex-1">
          <div className="px-5 pt-5">
            <CardTitle
              right={
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted">
                  <span className="flex items-center gap-1.5">
                    {running && <span className="h-1.5 w-1.5 rounded-full bg-evolution animate-pulse-dot" />}
                    {running ? "live · poll 4s" : "final state"}
                  </span>
                  <span>{graph?.nodes.length ?? 0} nodes</span>
                  <span>{graph?.edges.length ?? 0} edges</span>
                  <span>gen {maxGen}</span>
                </div>
              }
            >
              Evolution lineage
            </CardTitle>
            <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10.5px] text-muted">
              {STATUS_LEGEND.map((s) => (
                <span key={s.label} className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                  {s.label}
                </span>
              ))}
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-[2px] w-4 rounded bg-evolution opacity-60" />
                mutation
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-0 w-4 border-t-2 border-dashed border-intelligence" />
                crossover
              </span>
            </div>
          </div>
          <div className="h-[560px] px-3 pb-3">
            {graphError ? (
              <div className="p-4"><ErrorState message={graphError} /></div>
            ) : graphLoading && !graph ? (
              <div className="p-4"><Skeleton lines={7} /></div>
            ) : baselineOnly ? (
              <EmptyState
                title={running ? "Evolution in progress — the lineage appears with the first candidates" : "No candidates in this run yet"}
                hint="Every node is one mutation or crossover candidate; the graph fills in generation by generation as the engine discovers, mutates and competes."
              />
            ) : graph ? (
              <EvoGraph key={activeId ?? "none"} data={graph} onSelect={selectCandidate} />
            ) : null}
          </div>
        </Card>

        {/* candidate inspector */}
        <Card padded={false} className="w-full shrink-0 lg:sticky lg:top-[72px] lg:w-[400px] lg:max-h-[calc(100vh-96px)] lg:overflow-y-auto">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h3 className="text-[13px] font-semibold uppercase tracking-[0.14em] text-slate-300">
              Candidate inspector
            </h3>
            {selectedId && (
              <button
                onClick={clearSelection}
                className="text-muted transition-colors hover:text-slate-200"
                title="Clear selection"
                aria-label="Clear selection"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <div className="p-4">
            {!selectedId ? (
              <EmptyState
                title="Select a node in the lineage graph"
                hint="Each candidate's full dossier — code diff, verification evidence, benchmarks, ancestry and quality report — opens here."
              />
            ) : detailLoading ? (
              <Skeleton lines={8} />
            ) : detailError ? (
              <ErrorState message={detailError} />
            ) : detail ? (
              <InspectorContent
                key={detail.id}
                detail={detail}
                baseline={run?.baseline ?? {}}
              />
            ) : null}
          </div>
        </Card>
      </div>
    </div>
  );
}

function InspectorContent({
  detail,
  baseline,
}: {
  detail: CandidateDetail;
  baseline: RunDetail["baseline"];
}) {
  const [tab, setTab] = useState("overview");
  const base = baseline[detail.target] ?? null;
  const speedup = base && detail.time_ms ? base.median_ms / detail.time_ms : null;
  const rawSamples = detail.samples && Object.keys(detail.samples).length > 0
    ? detail.samples
    : detail.decision_note && Object.keys(detail.decision_note).length > 0
      ? detail.decision_note
      : null;

  return (
    <div>
      {/* identity header */}
      <div className="mb-3 rounded-lg border border-line bg-lab-2 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[13px] font-semibold text-slate-100">{detail.target}</span>
          <Badge color={statusBadgeColor(detail.status)}>{detail.status}</Badge>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-muted">
          <Mono className="text-slate-500">{detail.id}</Mono>
          <span>gen <Mono>{detail.generation}</Mono></span>
          {detail.island && <span>island <Mono>{detail.island}</Mono></span>}
          {detail.is_pareto && <span className="text-evolution">pareto</span>}
          {detail.selected && <span className="text-evolution">selected</span>}
        </div>
      </div>

      <Tabs
        tabs={[
          { key: "overview", label: "Overview" },
          { key: "code", label: "Code diff" },
          { key: "verification", label: "Verification", count: detail.verification.length },
          { key: "benchmarks", label: "Benchmarks" },
          { key: "ancestry", label: "Ancestry", count: detail.ancestry.length },
          { key: "quality", label: "Quality" },
        ]}
        active={tab}
        onChange={setTab}
      />

      <div className="mt-3 space-y-3 text-[12px]">
        {tab === "overview" && (
          <>
            <div className="rounded-lg border border-line bg-lab-2 px-3.5 py-1.5">
              <KV label="id"><Mono>{detail.id}</Mono></KV>
              <KV label="target"><Mono className="text-verification">{detail.target}</Mono></KV>
              <KV label="strategy">{detail.strategy}</KV>
              <KV label="kind">
                <Badge color={detail.strategy_kind === "crossover" ? "purple" : "slate"}>
                  {detail.strategy_kind}
                </Badge>
              </KV>
              <KV label="island"><Mono>{detail.island ?? "—"}</Mono></KV>
              <KV label="generation"><Mono>{detail.generation}</Mono></KV>
              <KV label="status"><Badge color={statusBadgeColor(detail.status)}>{detail.status}</Badge></KV>
              <KV label="pareto front"><Mono>{detail.is_pareto ? "yes" : "no"}</Mono></KV>
              <KV label="final pick"><Mono>{detail.selected ? "yes" : "no"}</Mono></KV>
            </div>
            {detail.status === "rejected" && detail.reject_reason && (
              <div className="rounded-lg border border-immune/40 bg-immune/5 px-3.5 py-2.5">
                <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-immune">
                  reject reason
                </div>
                <div className="mt-1 text-[12px] text-slate-200">{detail.reject_reason}</div>
              </div>
            )}
            <div>
              <SectionLabel>Decision note (judge rationale)</SectionLabel>
              {detail.decision_note && Object.keys(detail.decision_note).length > 0 ? (
                <JsonPre value={detail.decision_note} />
              ) : (
                <div className="text-[12px] text-muted">No decision note recorded.</div>
              )}
            </div>
          </>
        )}

        {tab === "code" && (
          <div>
            <SectionLabel>Patch applied to {detail.target}</SectionLabel>
            <DiffView diff={detail.diff} maxHeight={480} />
          </div>
        )}

        {tab === "verification" && (
          <div className="space-y-2">
            {detail.verification.length === 0 && (
              <div className="text-[12px] text-muted">No verification rows recorded yet.</div>
            )}
            {detail.verification.map((v, i) => (
              <div key={`${v.kind}-${i}`} className="rounded-lg border border-line bg-lab-2 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <Mono className="text-slate-200">{v.kind}</Mono>
                  <Badge color={statusBadgeColor(v.result)}>{v.result}</Badge>
                </div>
                {v.detail && <div className="mt-1 text-[11.5px] leading-relaxed text-muted">{v.detail}</div>}
                {v.counterexample && (
                  <div className="mt-2">
                    <SectionLabel>Counterexample</SectionLabel>
                    <JsonPre value={v.counterexample} maxHeight={160} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === "benchmarks" && (
          <>
            <div className="grid grid-cols-3 gap-2">
              <MiniStat label="time" value={fmtMs(detail.time_ms)} />
              <MiniStat label="memory" value={fmtKb(detail.mem_kb)} />
              <MiniStat label="complexity" value={detail.complexity != null ? detail.complexity : "—"} />
            </div>
            {base && (
              <div className="rounded-lg border border-line bg-lab-2 px-3.5 py-3">
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="text-muted">baseline median · {detail.target}</span>
                  <Mono className="text-slate-200">{fmtMs(base.median_ms)}</Mono>
                </div>
                <div className="mt-2 flex items-center justify-between text-[11.5px]">
                  <span className="text-muted">speedup vs baseline</span>
                  <Mono
                    className={
                      speedup == null
                        ? "text-slate-400"
                        : speedup > 1
                          ? "text-evolution"
                          : speedup < 1
                            ? "text-immune"
                            : "text-slate-300"
                    }
                  >
                    {fmtSpeedup(base.median_ms, detail.time_ms)}
                  </Mono>
                </div>
                <div className="mt-2 flex items-center justify-between text-[11.5px]">
                  <span className="text-muted">baseline peak memory</span>
                  <Mono className="text-slate-200">{fmtKb(base.peak_mem_kb)}</Mono>
                </div>
              </div>
            )}
            <div>
              <SectionLabel>Raw samples</SectionLabel>
              {rawSamples ? (
                <JsonPre value={rawSamples} maxHeight={260} />
              ) : (
                <div className="text-[12px] text-muted">No raw samples recorded.</div>
              )}
            </div>
          </>
        )}

        {tab === "ancestry" && (
          <>
            {detail.ancestry.length === 0 ? (
              <div className="text-[12px] text-muted">
                No ancestry recorded — this candidate descends directly from the baseline.
              </div>
            ) : (
              <div>
                <SectionLabel>Lineage chain</SectionLabel>
                <div>
                  {detail.ancestry.map((a, i) => (
                    <div key={`${a.id}-${i}`}>
                      {i > 0 && (
                        <div className="flex justify-center py-0.5">
                          <ArrowDown size={12} className="text-slate-600" />
                        </div>
                      )}
                      <div className="rounded-lg border border-line bg-lab-2 px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[11.5px] text-slate-200">{a.label}</span>
                          <span className="shrink-0 text-[10.5px] text-muted">gen <Mono>{a.gen}</Mono></span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px]">
                          <span className="truncate font-mono text-slate-600">{a.id}</span>
                          {a.island && <span className="shrink-0 text-muted">{a.island}</span>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div>
              <SectionLabel>Direct parents</SectionLabel>
              <div className="space-y-2">
                {detail.parents.length === 0 && (
                  <div className="text-[12px] text-muted">
                    No parents — generation-0 mutation seeded from the baseline.
                  </div>
                )}
                {detail.parents.map((p) => (
                  <div key={p.id} className="rounded-lg border border-line bg-lab-2 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <Mono className="truncate text-[11px] text-slate-200">{p.id}</Mono>
                      <Badge color={statusBadgeColor(p.status)}>{p.status}</Badge>
                    </div>
                    <div className="mt-1 truncate text-[11px] text-muted">
                      {p.strategy} · gen {p.generation} · {p.island}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === "quality" && <QualityTab quality={detail.quality} />}
      </div>
    </div>
  );
}

function QualityTab({ quality }: { quality: Record<string, unknown> | null }) {
  const q = quality;
  const analyzer = q && typeof q.analyzer === "string" ? q.analyzer : null;
  const lines = q && typeof q.lines === "number" ? q.lines : null;
  const maxLen = q && typeof q.max_line_length === "number" ? q.max_line_length : null;
  const hasDoc = q ? Boolean(q.has_docstring) : null;
  const todos = q && typeof q.todo_markers === "number" ? q.todo_markers : null;

  if (!q || (analyzer == null && lines == null && maxLen == null)) {
    return <div className="text-[12px] text-muted">No quality report recorded for this candidate.</div>;
  }

  return (
    <>
      {analyzer && (
        <div className="rounded-lg border border-line bg-lab-2 px-3.5 py-3">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
            Analyzer honesty note
          </div>
          <div className="mt-1.5 text-[12px] leading-relaxed text-slate-300">{analyzer}</div>
        </div>
      )}
      <div className="rounded-lg border border-line bg-lab-2 px-3.5 py-1.5">
        <KV label="lines"><Mono>{lines ?? "—"}</Mono></KV>
        <KV label="max line length">
          <Mono className={maxLen != null && maxLen > 120 ? "text-immune" : "text-slate-200"}>
            {maxLen ?? "—"}
          </Mono>
        </KV>
        <KV label="docstring">{hasDoc ? "present" : "absent"}</KV>
        <KV label="todo markers">
          <Mono className={todos != null && todos > 0 ? "text-immune" : "text-evolution"}>
            {todos ?? "—"}
          </Mono>
        </KV>
      </div>
      <JsonPre value={q} maxHeight={220} />
    </>
  );
}

function KV({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line/60 py-2 last:border-b-0">
      <span className="shrink-0 pt-0.5 text-[11px] text-muted">{label}</span>
      <span className="min-w-0 break-all text-right text-[12px] text-slate-200">{children}</span>
    </div>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-500">
      {children}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-lab-2 px-2.5 py-2 text-center">
      <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{label}</div>
      <div className="mt-1 truncate font-mono text-[13px] text-slate-100">{value}</div>
    </div>
  );
}

function JsonPre({ value, maxHeight = 220 }: { value: unknown; maxHeight?: number }) {
  return (
    <pre
      className="overflow-auto rounded-lg border border-line bg-[#0a1220] p-2.5 font-mono text-[11px] leading-[1.5] text-slate-300"
      style={{ maxHeight }}
    >
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

function PageSkeleton() {
  return (
    <div className="space-y-4">
      <div className="h-8 w-72 animate-pulse rounded bg-slate-800/70" />
      <div className="flex gap-4">
        <div className="h-[560px] flex-1 animate-pulse rounded-xl bg-lab" />
        <div className="hidden h-[560px] w-[400px] animate-pulse rounded-xl bg-lab lg:block" />
      </div>
    </div>
  );
}
