"use client";
// Artificial Immune System — every candidate is attacked by the Adversary,
// replayed against remembered failures from prior shifts and checked with Z3.
// Incorrect candidates are rejected here, with executable evidence attached.
import { Fragment, Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronDown, Dna, ShieldAlert } from "lucide-react";
import {
  Badge, Button, Card, CardTitle, EmptyState, ErrorState, Mono, PageHeader,
  Select, Skeleton, StatCard, statusBadgeColor, Table,
} from "@/components/ui/kit";
import { api } from "@/lib/api";
import { useActiveRun, useRun } from "@/lib/runs";
import type { ImmuneData, MemoryData } from "@/lib/types";

const SOURCE_COLORS: Record<string, string> = {
  adversary: "text-immune",
  immune_replay: "text-intelligence",
  regression: "text-verification",
  z3: "text-amber-400",
};

type CexInput = ImmuneData["counterexamples"][number]["input"];

export default function ImmunePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ImmuneInner />
    </Suspense>
  );
}

function ImmuneInner() {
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

  // immune data — polled every 4s while the run executes
  const [immune, setImmune] = useState<ImmuneData | null>(null);
  const [immuneLoading, setImmuneLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadImmune = useCallback(() => {
    if (!activeId) return;
    api.immune(activeId)
      .then((d) => { setImmune(d); setError(null); })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load immune data."))
      .finally(() => setImmuneLoading(false));
  }, [activeId]);

  useEffect(() => {
    if (!activeId) return;
    setImmune(null);
    setImmuneLoading(true);
    setError(null);
    loadImmune();
    if (!running) return;
    const t = setInterval(loadImmune, 4000);
    return () => clearInterval(t);
  }, [activeId, running, loadImmune]);

  // cross-run immune memory scoped to this repository
  const repo = run?.repo_name ?? null;
  const [memory, setMemory] = useState<MemoryData | null>(null);
  const loadMemory = useCallback(() => {
    if (!repo) return;
    api.memory(repo).then(setMemory).catch(() => {});
  }, [repo]);

  useEffect(() => {
    if (!repo) return;
    loadMemory();
    if (!running) return;
    const t = setInterval(loadMemory, 4000);
    return () => clearInterval(t);
  }, [repo, running, loadMemory]);

  const [expanded, setExpanded] = useState<number | null>(null);

  if (runs.length === 0 && !runsLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Artificial Immune System" subtitle="Every candidate is attacked by the Adversary, replayed against remembered failures and checked with Z3 — incorrect code is rejected with executable evidence." />
        <EmptyState
          title="No runs in the engine yet"
          hint="Start a Night Shift: once candidates begin to flow, every rejection and counterexample lands here."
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

  const categories = Object.entries(immune?.categories ?? {})
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  const maxCat = Math.max(1, ...categories.map(([, v]) => v));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Artificial Immune System"
        subtitle="Every candidate is attacked by the Adversary, replayed against remembered failures and checked with Z3 — incorrect code is rejected with executable evidence."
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

      {/* top metrics */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard
          label="Tested variants"
          value={immune?.tested_variants ?? 0}
          sub="passed through the verification pipeline"
          pulse={running}
        />
        <StatCard
          label="Rejected variants"
          value={immune?.rejected_variants.length ?? 0}
          accent="text-immune"
          sub="with executable evidence"
        />
        <StatCard
          label="Counterexamples"
          value={immune?.counterexamples.length ?? 0}
          accent="text-verification"
          sub="stored as reusable adversarial inputs"
        />
        <StatCard
          label="Remembered failures"
          value={immune?.remembered_failures.length ?? 0}
          accent="text-intelligence"
          sub="from prior shifts on this repo"
        />
        <StatCard
          label="Replay checks"
          value={immune?.replays.length ?? 0}
          accent="text-evolution"
          sub="immune_replay verifications"
        />
      </div>

      {immuneLoading && !immune ? (
        <Card><Skeleton lines={9} /></Card>
      ) : immune ? (
        <>
          {/* counterexamples */}
          <Card padded={false}>
            <div className="p-5 pb-0">
              <CardTitle
                right={
                  <span className="flex items-center gap-1.5 font-mono text-[11px] text-muted">
                    {running && <span className="h-1.5 w-1.5 rounded-full bg-evolution animate-pulse-dot" />}
                    {immune.counterexamples.length} stored · click a row to inspect
                  </span>
                }
              >
                Counterexamples
              </CardTitle>
            </div>
            <div className="p-5 pt-3">
              {immune.counterexamples.length === 0 ? (
                <EmptyState
                  title="No counterexamples — nothing incorrect survived"
                  hint="That is the desired state. The Adversary, Z3 and immune replay keep hunting every generation; any candidate that breaks a property or reference test is rejected with the evidence attached."
                />
              ) : (
                <Table head={["target", "source", "input", "expected → actual"]}>
                  {immune.counterexamples.map((c) => (
                    <Fragment key={c.id}>
                      <tr
                        className={`cursor-pointer transition-colors hover:bg-lab-2 ${expanded === c.id ? "bg-lab-2" : ""}`}
                        onClick={() => setExpanded(expanded === c.id ? null : c.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setExpanded(expanded === c.id ? null : c.id);
                          }
                        }}
                        tabIndex={0}
                        aria-expanded={expanded === c.id}
                      >
                        <td className="px-3.5 py-2.5">
                          <span className="flex items-center gap-1.5">
                            <ChevronDown
                              size={13}
                              className={`shrink-0 text-slate-600 transition-transform ${expanded === c.id ? "rotate-180" : ""}`}
                            />
                            <Mono className="truncate text-slate-200">{c.target}</Mono>
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <Mono className={SOURCE_COLORS[c.source] ?? "text-muted"}>{c.source}</Mono>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <Mono className="block max-w-[220px] truncate text-slate-400" >
                            {inputLabel(c.input)}
                          </Mono>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <span className="flex items-center gap-1.5 font-mono text-[11px]">
                            <span className="max-w-[150px] truncate text-evolution">{shortJson(c.expected)}</span>
                            <span className="text-slate-600">→</span>
                            <span className="max-w-[150px] truncate text-immune">{shortJson(c.actual)}</span>
                          </span>
                        </td>
                      </tr>
                      {expanded === c.id && (
                        <tr>
                          <td colSpan={4} className="px-3.5 pb-3.5">
                            <div className="rounded-lg border border-immune/30 bg-immune/5 p-3.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
                                  property violated
                                </span>
                                <Mono className="text-amber-400">{c.property}</Mono>
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
                                  variant
                                </span>
                                <Mono className="text-slate-400">{c.variant_id ?? "—"}</Mono>
                              </div>
                              <div className="mt-3 grid gap-3 md:grid-cols-3">
                                <DetailBlock label="input" data={c.input} />
                                <DetailBlock label="expected" data={c.expected} accent="text-evolution" />
                                <DetailBlock label="actual" data={c.actual} accent="text-immune" />
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </Table>
              )}
            </div>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* failure categories */}
            <Card>
              <CardTitle right={<span className="font-mono text-[11px] text-muted">by violated property</span>}>
                Failure categories
              </CardTitle>
              <div className="space-y-3">
                {categories.length === 0 && (
                  <div className="text-[12px] text-muted">
                    No failure categories recorded — no candidate has been caught by the Adversary or Z3 yet.
                  </div>
                )}
                {categories.map(([k, v]) => (
                  <div key={k}>
                    <div className="flex items-center justify-between text-[11.5px]">
                      <span className="text-slate-300">{k}</span>
                      <Mono className="text-immune">{v}</Mono>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-immune transition-all"
                        style={{ width: `${(v / maxCat) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            {/* rejected variants */}
            <Card padded={false}>
              <div className="p-5 pb-0">
                <CardTitle right={<span className="font-mono text-[11px] text-muted">{immune.rejected_variants.length} total</span>}>
                  Rejected variants
                </CardTitle>
              </div>
              <div className="p-5 pt-3">
                {immune.rejected_variants.length === 0 ? (
                  <div className="text-[12px] text-muted">No variant has been rejected yet.</div>
                ) : (
                  <div className="max-h-[300px] overflow-y-auto">
                    <Table head={["variant id", "target", "strategy", "gen", "island", "reject reason"]}>
                      {immune.rejected_variants.map((r) => (
                        <tr key={r.id}>
                          <td className="px-3.5 py-2.5"><Mono className="text-slate-300">{r.id.slice(0, 14)}</Mono></td>
                          <td className="px-3.5 py-2.5"><Mono className="text-verification">{r.target}</Mono></td>
                          <td className="max-w-[170px] truncate px-3.5 py-2.5 text-slate-300" title={r.strategy}>{r.strategy}</td>
                          <td className="px-3.5 py-2.5"><Mono>{r.generation}</Mono></td>
                          <td className="px-3.5 py-2.5"><Mono>{r.island}</Mono></td>
                          <td className="px-3.5 py-2.5 text-[11.5px] leading-snug text-muted">{r.reject_reason ?? "—"}</td>
                        </tr>
                      ))}
                    </Table>
                  </div>
                )}
              </div>
            </Card>
          </div>

          {/* immune memory from prior runs */}
          <Card>
            <CardTitle
              right={
                memory && (
                  <span className="font-mono text-[11px] text-muted">
                    {memory.runs.length} runs · {memory.immune_memory.length} entries · repo {memory.repo_key}
                  </span>
                )
              }
            >
              Immune memory from previous shifts
            </CardTitle>
            <div className="mb-3 rounded-lg border border-intelligence/30 bg-intelligence/5 px-3.5 py-2.5 text-[12px] leading-relaxed text-slate-300">
              Counterexamples captured on earlier Night Shifts of this repository are replayed
              against every new candidate before it can be verified — a variant that reintroduces
              a known failure is rejected immediately, before wasting benchmark budget.
            </div>
            {immune.remembered_failures.length === 0 ? (
              <div className="text-[12px] text-muted">
                No remembered failures yet — immune memory builds up across runs on the same repository.
              </div>
            ) : (
              <div className="max-h-[260px] overflow-y-auto">
                <Table head={["target", "property", "source", "input", "from run"]}>
                  {immune.remembered_failures.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3.5 py-2.5"><Mono className="text-verification">{r.target}</Mono></td>
                      <td className="px-3.5 py-2.5"><Mono className="text-amber-400">{r.property}</Mono></td>
                      <td className="px-3.5 py-2.5"><Mono className={SOURCE_COLORS[r.source] ?? "text-muted"}>{r.source}</Mono></td>
                      <td className="px-3.5 py-2.5">
                        <Mono className="block max-w-[220px] truncate text-slate-400">{inputLabel(r.input)}</Mono>
                      </td>
                      <td className="px-3.5 py-2.5"><Mono className="text-slate-500">{r.from_run.slice(0, 12)}</Mono></td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}
            <div className="mt-4">
              <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                Replay results on this run
              </div>
              {immune.replays.length === 0 ? (
                <div className="text-[12px] text-muted">No immune replays recorded yet.</div>
              ) : (
                <div className="max-h-[220px] overflow-y-auto">
                  <Table head={["variant id", "result", "detail"]}>
                    {immune.replays.map((r, i) => (
                      <tr key={`${r.variant_id}-${i}`}>
                        <td className="px-3.5 py-2.5"><Mono className="text-slate-300">{r.variant_id.slice(0, 14)}</Mono></td>
                        <td className="px-3.5 py-2.5"><Badge color={statusBadgeColor(r.result)}>{r.result}</Badge></td>
                        <td className="px-3.5 py-2.5 text-[11.5px] text-muted">{r.detail ?? "—"}</td>
                      </tr>
                    ))}
                  </Table>
                </div>
              )}
            </div>
          </Card>
        </>
      ) : null}

      {/* honesty note */}
      <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-5 py-3.5">
        <ShieldAlert size={16} className="mt-0.5 shrink-0 text-amber-400" />
        <div className="text-[12.5px] leading-relaxed text-slate-300">
          <span className="font-medium text-slate-100">Integrity note —</span> reference tests are
          protected from candidate agents; no candidate may improve its fitness by deleting tests
          or weakening assertions. Every accepted patch must still pass the untouched reference suite.
        </div>
      </div>
    </div>
  );
}

function inputLabel(input: CexInput): string {
  if (input.args) return JSON.stringify(input.args);
  if (input.counterexample) return JSON.stringify(input.counterexample);
  return JSON.stringify(input);
}

function shortJson(v: unknown): string {
  if (v === undefined) return "undefined";
  let s: string;
  try {
    s = JSON.stringify(v);
  } catch {
    s = String(v);
  }
  if (s == null) s = String(v);
  return s.length > 44 ? `${s.slice(0, 44)}…` : s;
}

function DetailBlock({ label, data, accent = "text-slate-200" }: { label: string; data: unknown; accent?: string }) {
  return (
    <div>
      <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">{label}</div>
      <pre
        className={`overflow-auto rounded-lg border border-line bg-[#0a1220] p-2.5 font-mono text-[11px] leading-[1.5] ${accent}`}
        style={{ maxHeight: 140 }}
      >
        {JSON.stringify(data, null, 2)}
      </pre>
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="space-y-4">
      <div className="h-8 w-72 animate-pulse rounded bg-slate-800/70" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-[86px] animate-pulse rounded-xl bg-lab" />
        ))}
      </div>
      <div className="h-[280px] animate-pulse rounded-xl bg-lab" />
    </div>
  );
}
