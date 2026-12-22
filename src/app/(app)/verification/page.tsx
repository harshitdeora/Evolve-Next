"use client";
// Formal Verification (Z3) — equivalence-checking evidence, the modeled domain,
// and behavioural (testing) evidence kept as clearly separated evidence classes.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Dna, FlaskConical, Sigma, ShieldCheck } from "lucide-react";
import {
  Badge, Button, Card, CardTitle, EmptyState, ErrorState, Mono, PageHeader,
  Select, Skeleton, StatCard, statusBadgeColor, Table,
} from "@/components/ui/kit";
import { api } from "@/lib/api";
import { useActiveRun, useRun } from "@/lib/runs";
import type { VerificationData } from "@/lib/types";

const truncate = (s: string | null | undefined, n: number): string =>
  !s ? "—" : s.length > n ? `${s.slice(0, n)}…` : s;

const isFormalKind = (kind: string): boolean =>
  kind === "z3" || kind === "z3_pair" || kind === "formal" || kind.startsWith("z3_");

const splitKey = (key: string): { kind: string; result: string } => {
  const idx = key.indexOf(":");
  return idx >= 0
    ? { kind: key.slice(0, idx), result: key.slice(idx + 1) }
    : { kind: key, result: "result" };
};

type StatusExplain = {
  result: string;
  color: "green" | "red" | "amber" | "slate";
  title: string;
  text: string;
};

const STATUS_EXPLAIN: StatusExplain[] = [
  {
    result: "unsat",
    color: "green",
    title: "UNSAT — equivalence established",
    text: "No input within the modeled domain can make the candidate differ from its baseline. A proof, not just a passing test.",
  },
  {
    result: "sat",
    color: "red",
    title: "SAT — counterexample found",
    text: "The solver produced a concrete input where the candidate disagrees with the baseline — the variant is semantically wrong.",
  },
  {
    result: "unknown",
    color: "amber",
    title: "UNKNOWN — solver gave up",
    text: "Timeout or indeterminate encoding. Treated as unproven; no formal claim is made from this row.",
  },
  {
    result: "unsupported",
    color: "slate",
    title: "UNSUPPORTED — outside modeled subset",
    text: "The code uses constructs the encoding does not cover. Reported honestly — never claimed as proven.",
  },
];

function DomainRow({ label, text }: { label: string; text?: string }) {
  return (
    <div className="rounded-lg border border-line bg-lab-2 px-3.5 py-2.5">
      <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">{label}</div>
      <div className="mt-1 text-[12px] leading-snug text-muted">{text || "—"}</div>
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton lines={2} />
      <div className="h-[190px] animate-pulse rounded-xl border border-line bg-lab" />
      <div className="h-[300px] animate-pulse rounded-xl border border-line bg-lab" />
    </div>
  );
}

export default function VerificationPage() {
  const { activeId, runs, setActive, loading: runsLoading } = useActiveRun();
  const { run } = useRun(activeId, 4000);
  const running = run?.status === "running";

  const [data, setData] = useState<VerificationData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setError(null);
  }, [activeId]);

  // initial load + 4s poll while the run is live
  useEffect(() => {
    if (!activeId) return;
    let stop = false;
    const load = () => {
      api.verification(activeId)
        .then((d) => {
          if (!stop) {
            setData(d);
            setError(null);
          }
        })
        .catch((e) => {
          if (!stop) setError(e instanceof Error ? e.message : "Failed to load verification data");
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

  const formal = data?.formal ?? [];
  const summary = data?.summary ?? {};
  const modeled = data?.modeled_domain;

  const counts = useMemo(
    () => ({
      unsat: formal.filter((r) => r.result === "unsat").length,
      sat: formal.filter((r) => r.result === "sat").length,
      unknown: formal.filter((r) => r.result === "unknown").length,
      unsupported: formal.filter((r) => r.result === "unsupported").length,
    }),
    [formal],
  );

  // aggregated kind:result counts from the summary map; fall back to aggregating
  // raw results when the backend has not filled the summary yet
  const behavioural = useMemo(() => {
    const entries = Object.entries(summary).filter(([k]) => !isFormalKind(splitKey(k).kind));
    if (entries.length > 0) return entries;
    const agg = new Map<string, number>();
    for (const r of data?.results ?? []) {
      if (isFormalKind(r.kind)) continue;
      const key = `${r.kind}:${r.result}`;
      agg.set(key, (agg.get(key) ?? 0) + 1);
    }
    return [...agg.entries()];
  }, [summary, data]);

  const behaviouralTotal = behavioural.reduce((acc, [, n]) => acc + n, 0);
  const noRows =
    formal.length === 0 && behavioural.length === 0 && (data?.results ?? []).length === 0;

  const noRuns = !runsLoading && runs.length === 0;
  const showSkeleton = (runsLoading && runs.length === 0) || (activeId != null && !data && !error);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Formal Verification (Z3)"
        subtitle="Equivalence checking of candidates against their baselines with the Z3 solver — bounded by an explicit modeled domain, and always separated from ordinary testing evidence."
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
          hint="Start a night-shift run — verification evidence appears as candidates reach the verification stage."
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
          {/* explainer — what formal verification means here */}
          <div className="rounded-xl border border-verification/40 bg-verification/5 p-5">
            <div className="mb-3 flex items-center gap-2.5">
              <Sigma size={17} strokeWidth={1.8} className="text-verification" />
              <h3 className="text-[14px] font-semibold text-slate-100">
                What formal verification means here
              </h3>
            </div>
            <p className="max-w-4xl text-[12.5px] leading-relaxed text-muted">
              The Mathematician agent encodes baseline and candidate behaviour as Z3 constraint
              programs and checks whether any input in the modeled domain can make them disagree.
              UNSAT is a proof of equivalence inside that domain — stronger than any number of
              passing tests, but strictly bounded by what the encoding covers. Results outside that
              boundary are labeled honestly rather than claimed.
            </p>

            <div className="mt-4 grid gap-2 lg:grid-cols-3">
              <DomainRow label="modeled input" text={modeled?.input} />
              <DomainRow label="constructs supported" text={modeled?.constructs} />
              <DomainRow label="explicitly not supported" text={modeled?.not_supported} />
            </div>

            <div className="mt-4 grid gap-2.5 md:grid-cols-2">
              {STATUS_EXPLAIN.map((s) => (
                <div
                  key={s.result}
                  className="flex items-start gap-2.5 rounded-lg border border-line bg-lab-2 px-3.5 py-2.5"
                >
                  <Badge color={s.color} className="mt-0.5 shrink-0 uppercase">
                    {s.result}
                  </Badge>
                  <div className="min-w-0">
                    <div className="text-[12px] font-medium text-slate-200">{s.title}</div>
                    <div className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{s.text}</div>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-start gap-2 px-1 text-[11.5px] leading-relaxed text-muted">
              <ShieldCheck size={14} strokeWidth={1.8} className="mt-0.5 shrink-0 text-verification" />
              <span>
                The engine never upgrades a formal result: SAT, UNKNOWN and UNSUPPORTED candidates are
                handled like unproven variants and must still pass the full behavioural and quality gates.
              </span>
            </div>
          </div>

          {noRows ? (
            <EmptyState
              title="No verification rows yet"
              hint="Formal equivalence checks and behavioural gates run once candidates reach the verification stage of a generation."
            />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                <StatCard label="UNSAT proofs" value={counts.unsat} accent="text-evolution" sub="equivalence established" />
                <StatCard label="SAT counterex." value={counts.sat} accent="text-immune" sub="candidates differ" />
                <StatCard label="Unknown" value={counts.unknown} accent="text-amber-400" sub="solver gave up" />
                <StatCard label="Unsupported" value={counts.unsupported} accent="text-slate-300" sub="outside modeled subset" />
                <StatCard label="Behavioural checks" value={behaviouralTotal} accent="text-verification" sub="testing evidence entries" />
              </div>

              {/* formal (Z3) rows */}
              <Card>
                <CardTitle
                  right={<span className="font-mono text-[11px] text-muted">{formal.length} Z3 rows</span>}
                >
                  Formal results
                </CardTitle>
                {formal.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-[12.5px] text-muted">
                    No Z3 rows yet — formal equivalence checks run after the behavioural gates pass.
                  </div>
                ) : (
                  <div className="max-h-96 overflow-y-auto">
                    <Table head={["variant", "kind", "result", "detail", "counterexample"]}>
                      {formal.map((r, i) => (
                        <tr key={`${r.variant_id}-${r.kind}-${i}`} className="transition-colors hover:bg-lab-2/60">
                          <td className="px-3.5 py-2">
                            <span className="font-mono text-[11.5px] text-slate-200" title={r.variant_id}>
                              {truncate(r.variant_id, 14)}
                            </span>
                          </td>
                          <td className="px-3.5 py-2">
                            <Mono className="text-slate-400">{r.kind}</Mono>
                          </td>
                          <td className="px-3.5 py-2">
                            <Badge color={statusBadgeColor(r.result)}>{r.result}</Badge>
                          </td>
                          <td className="max-w-[300px] px-3.5 py-2 text-[12px] leading-snug text-muted">
                            {r.detail ?? "—"}
                          </td>
                          <td className="px-3.5 py-2">
                            {r.counterexample ? (
                              <span
                                className="font-mono text-[10.5px] text-amber-300"
                                title={JSON.stringify(r.counterexample)}
                              >
                                {`${JSON.stringify(r.counterexample).slice(0, 88)}…`}
                              </span>
                            ) : (
                              <span className="text-slate-600">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </Table>
                  </div>
                )}
              </Card>

              {/* behavioural evidence — distinct evidence class */}
              <Card>
                <CardTitle
                  right={<span className="font-mono text-[11px] text-muted">{behaviouralTotal} total</span>}
                >
                  Behavioural verification (testing evidence)
                </CardTitle>
                {behavioural.length === 0 ? (
                  <div className="text-[12.5px] text-muted">No behavioural checks recorded yet.</div>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {behavioural.map(([key, count]) => {
                      const { kind, result } = splitKey(key);
                      return (
                        <div key={key} className="flex items-center gap-2 rounded-lg border border-line bg-lab-2 px-3 py-2">
                          <span className="truncate font-mono text-[11.5px] text-slate-300" title={key}>
                            {kind}
                          </span>
                          <Badge color={statusBadgeColor(result)}>{result}</Badge>
                          <span className="ml-auto font-mono text-[12px] text-slate-100">{count}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="mt-4 rounded-lg border border-line bg-lab-2 px-3.5 py-3">
                  <div className="mb-1 flex items-center gap-1.5 text-[12px] font-medium text-slate-300">
                    <FlaskConical size={14} strokeWidth={1.8} className="text-verification" />
                    Distinct evidence classes
                  </div>
                  <p className="text-[11.5px] leading-relaxed text-muted">
                    Formal evidence (UNSAT proofs) covers only the modeled domain, while behavioural
                    checks exercise the real implementation with generated inputs and the
                    repository&apos;s own test suite. Both classes are required before a variant is
                    trusted — neither substitutes for the other.
                  </p>
                </div>
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
