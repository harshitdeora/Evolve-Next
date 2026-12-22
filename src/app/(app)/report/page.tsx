"use client";
// Morning Intelligence Report — the Reporter agent's end-of-shift compilation:
// outcome banner, verified metrics and the full markdown report, rendered with
// a local lightweight markdown parser (no dependencies).
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle, CheckCircle2, Download, FileText, List, Printer, SearchX, XCircle,
} from "lucide-react";
import {
  Badge, Button, Card, CardTitle, EmptyState, ErrorState, Mono, Select, Skeleton,
  StatCard, Table, statusBadgeColor,
} from "@/components/ui/kit";
import { api, timeAgo } from "@/lib/api";
import { useActiveRun, useRun } from "@/lib/runs";
import type { ReportData } from "@/lib/types";

export default function ReportPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ReportInner />
    </Suspense>
  );
}

function ReportInner() {
  const searchParams = useSearchParams();
  const runParam = searchParams.get("run");
  const { activeId, setActive, runs, loading: runsLoading } = useActiveRun();
  const { run } = useRun(activeId);
  const [data, setData] = useState<ReportData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const appliedParam = useRef<string | null>(null);

  const load = useCallback((id: string) => {
    api.report(id)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => {
        setData(null);
        setError(e instanceof Error ? e.message : "Failed to load report");
      })
      .finally(() => setLoading(false));
  }, []);

  // ?run=<id> deep link — activate once
  useEffect(() => {
    if (runParam && appliedParam.current !== runParam) {
      appliedParam.current = runParam;
      setActive(runParam);
    }
  }, [runParam, setActive]);

  // reload whenever the selected run changes
  useEffect(() => {
    if (!activeId) return;
    setLoading(true);
    load(activeId);
  }, [activeId, load]);

  // while pending, gently poll so the page flips to "available" live
  useEffect(() => {
    if (!activeId || data?.status !== "pending") return;
    const t = setInterval(() => load(activeId), 10000);
    return () => clearInterval(t);
  }, [activeId, data?.status, load]);

  if (!runsLoading && runs.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader />
        <EmptyState
          title="No runs to report on yet"
          hint="The Morning Intelligence Report is compiled at the end of every night shift. Connect a repository and launch your first shift to generate one."
          action={
            <Link href="/connect">
              <Button variant="primary"><FileText size={14} /> Connect a repository</Button>
            </Link>
          }
        />
      </div>
    );
  }

  if (!activeId || (loading && !data)) {
    return (
      <div className="space-y-4">
        <PageHeader />
        <div className="h-[110px] animate-pulse rounded-xl bg-lab" />
        <div className="h-[420px] animate-pulse rounded-xl bg-lab" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6">
        <PageHeader />
        <ErrorState message={error} />
      </div>
    );
  }

  if (!data) return <PageSkeleton />;

  const activeMeta = runs.find((r) => r.run_id === activeId) ?? null;
  const exportCls =
    "inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-lab-2 px-3.5 py-2 text-[13px] font-medium text-slate-200 transition-colors hover:border-slate-500 hover:bg-[#1a2941]";

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          runs.length > 0 && (
            <>
              <Select
                value={activeId}
                onChange={(v) => setActive(v)}
                options={runs.map((r) => ({
                  value: r.run_id,
                  label: `${r.repo_name} · ${r.run_id.slice(0, 10)} · ${r.status}`,
                }))}
              />
              <a href={api.reportExportUrl(activeId, "md")} download className={exportCls} title="Download report as Markdown">
                <Download size={14} /> Markdown
              </a>
              <a href={api.reportExportUrl(activeId, "json")} download className={exportCls} title="Download report as JSON">
                <Download size={14} /> JSON
              </a>
              <Button variant="default" onClick={() => window.print()} title="Print the report">
                <Printer size={14} /> Print
              </Button>
            </>
          )
        }
      />

      {data.status === "pending" ? (
        <PendingCard runStatus={run?.status ?? null} runPhase={run?.phase ?? null} runGen={run?.generation ?? null} preview={data.preview_metrics ?? null} />
      ) : (
        <>
          <OutcomeBanner outcome={data.outcome} meta={activeMeta} />
          <MetricsGrid metrics={data.metrics ?? null} />
          <ReportBodyCard markdown={data.markdown} />
        </>
      )}
    </div>
  );
}

function PageHeader({ actions }: { actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="flex items-center gap-2.5">
          <FileText size={18} className="text-evolution" strokeWidth={1.8} />
          <h1 className="text-xl font-semibold text-slate-100">Morning Intelligence Report</h1>
        </div>
        <p className="mt-1.5 max-w-3xl text-[13px] leading-relaxed text-muted">
          Compiled by the Reporter agent at the end of every night shift — outcome, verified metrics,
          formal evidence, honest limitations. No marketing, just what survived verification.
        </p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ------------------------------- pending ---------------------------------- */

function PendingCard({
  runStatus,
  runPhase,
  runGen,
  preview,
}: {
  runStatus: string | null;
  runPhase: string | null;
  runGen: number | null;
  preview: Record<string, number> | null;
}) {
  const m = preview ?? {};
  const cards: { label: string; value: number; accent: string }[] = [
    { label: "Variants", value: pickNum(m, ["variants", "variants_created", "variants_total"]), accent: "text-slate-100" },
    { label: "Verified", value: pickNum(m, ["verified", "variants_verified", "verified_count"]), accent: "text-evolution" },
    { label: "Rejected", value: pickNum(m, ["rejected", "variants_rejected", "rejected_count"]), accent: "text-immune" },
    { label: "Crossovers", value: pickNum(m, ["crossovers"]), accent: "text-intelligence" },
    { label: "Counterexamples", value: pickNum(m, ["counterexamples", "counterexamples_found", "immune_items"]), accent: "text-amber-400" },
  ].filter((c) => c.value != null) as { label: string; value: number; accent: string }[];

  return (
    <Card className="border-intelligence/30">
      <div className="flex flex-wrap items-center gap-3">
        <span className="h-2 w-2 rounded-full bg-intelligence animate-pulse-dot" />
        <div className="text-[14.5px] font-semibold text-slate-100">
          Report will be generated at the end of the shift
        </div>
        {runStatus && (
          <Badge color={statusBadgeColor(runStatus)}>
            {runStatus}
            {runPhase ? ` · phase ${runPhase}` : ""}
            {runGen != null ? ` · gen ${runGen}` : ""}
          </Badge>
        )}
      </div>
      <p className="mt-2.5 max-w-3xl text-[12.5px] leading-relaxed text-muted">
        The Reporter agent drafts the full intelligence report — outcome verdict, baseline-vs-verified
        table, Pareto options, formal evidence and remaining limitations — once the run completes.
        Live counters below update as evolution progresses.
      </p>
      {cards.length > 0 ? (
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
          {cards.map((c) => (
            <StatCard key={c.label} label={c.label} value={c.value} accent={c.accent} pulse />
          ))}
        </div>
      ) : (
        <div className="mt-4 rounded-lg border border-line bg-lab-2 px-3.5 py-3 text-[12px] text-muted">
          Preview counters not published yet — they appear once the first generation completes.
        </div>
      )}
    </Card>
  );
}

/* ------------------------------- banner ----------------------------------- */

function OutcomeBanner({
  outcome,
  meta,
}: {
  outcome: string | null;
  meta: { repo_name: string; branch: string; finished_at: string | null } | null;
}) {
  const b = bannerFor(outcome);
  return (
    <div className={`flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border px-6 py-5 animate-rise ${b.wrap}`}>
      {b.icon}
      <div className="min-w-0 flex-1">
        <div className={`text-[17px] font-bold tracking-[0.08em] ${b.titleCls}`}>{b.title}</div>
        <div className="mt-1 text-[12.5px] leading-relaxed text-muted">{b.sub}</div>
      </div>
      <div className="flex flex-col items-end gap-1.5">
        <Badge color={statusBadgeColor(outcome ?? "")}>{outcome ?? "unknown"}</Badge>
        {meta && (
          <span className="text-[11px] text-slate-600">
            <Mono>{meta.repo_name}</Mono>@{meta.branch}
            {meta.finished_at ? ` · finished ${timeAgo(meta.finished_at)}` : ""}
          </span>
        )}
      </div>
    </div>
  );
}

function bannerFor(outcome: string | null): {
  wrap: string;
  icon: React.ReactNode;
  title: string;
  titleCls: string;
  sub: string;
} {
  switch (outcome) {
    case "improvement_verified":
      return {
        wrap: "border-evolution/40 bg-evolution/10 glow-emerald",
        icon: <CheckCircle2 size={28} strokeWidth={1.8} className="shrink-0 text-evolution" />,
        title: "IMPROVEMENT VERIFIED",
        titleCls: "text-evolution",
        sub: "The run recorded a selected candidate and measured improvement. Review the evidence below for the checks actually performed and any unsupported formal results.",
      };
    case "no_valid_improvement":
      return {
        wrap: "border-line bg-lab-2",
        icon: <SearchX size={28} strokeWidth={1.8} className="shrink-0 text-slate-400" />,
        title: "NO VALID IMPROVEMENT FOUND",
        titleCls: "text-slate-200",
        sub: "Honest result — no candidate outperformed the baseline under full verification. Every rejected attempt is stored with executable counterexamples for future shifts.",
      };
    case "incomplete":
      return {
        wrap: "border-amber-500/40 bg-amber-500/10",
        icon: <AlertTriangle size={28} strokeWidth={1.8} className="shrink-0 text-amber-400" />,
        title: "INCOMPLETE (STOPPED EARLY)",
        titleCls: "text-amber-400",
        sub: "The shift ended before its budget expired — the results below were collected up to the point of termination.",
      };
    case "failed":
      return {
        wrap: "border-immune/40 bg-immune/10",
        icon: <XCircle size={28} strokeWidth={1.8} className="shrink-0 text-immune" />,
        title: "FAILED",
        titleCls: "text-immune",
        sub: "The run crashed or errored — open the Command Center to inspect recovery state and durable checkpoints.",
      };
    default:
      return {
        wrap: "border-line bg-lab-2",
        icon: <AlertTriangle size={28} strokeWidth={1.8} className="shrink-0 text-slate-400" />,
        title: outcome ? outcome.toUpperCase() : "OUTCOME UNKNOWN",
        titleCls: "text-slate-200",
        sub: "The run finished without a recognized outcome classification.",
      };
  }
}

/* ------------------------------- metrics ---------------------------------- */

function MetricsGrid({ metrics }: { metrics: Record<string, number> | null }) {
  const m = metrics ?? {};
  const cards = buildMetricCards(m);
  if (cards.length === 0) return null;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7">
      {cards.map((c) => (
        <StatCard key={c.label} label={c.label} value={c.value} sub={c.sub} accent={c.accent} />
      ))}
    </div>
  );
}

function buildMetricCards(m: Record<string, number>): { label: string; value: string | number; sub?: string; accent?: string }[] {
  const out: { label: string; value: string | number; sub?: string; accent?: string }[] = [];

  const secKey = ["duration_s", "elapsed_s", "duration"].find((k) => m[k] != null);
  const minKey = ["duration_min", "duration_minutes"].find((k) => m[k] != null);
  if (secKey != null) out.push({ label: "Duration", value: fmtDurationSec(m[secKey]), sub: "wall clock" });
  else if (minKey != null) out.push({ label: "Duration", value: `${m[minKey]}m`, sub: "budget" });

  const generations = pickNum(m, ["generations", "generation"]);
  if (generations != null) out.push({ label: "Generations", value: generations, sub: "evolutionary cycles", accent: "text-verification" });

  const variants = pickNum(m, ["variants", "variants_created", "variants_total"]);
  if (variants != null) out.push({ label: "Variants", value: variants, sub: "candidates generated" });

  const verified = pickNum(m, ["verified", "variants_verified", "verified_count"]);
  if (verified != null) out.push({ label: "Verified", value: verified, sub: "survived all gates", accent: "text-evolution" });

  const crossovers = pickNum(m, ["crossovers"]);
  if (crossovers != null) out.push({ label: "Crossovers", value: crossovers, sub: "multi-parent offspring", accent: "text-intelligence" });

  const rejected = pickNum(m, ["rejected", "variants_rejected", "rejected_count"]);
  if (rejected != null) out.push({ label: "Rejected", value: rejected, sub: "with stored evidence", accent: "text-immune" });

  const counterexamples = pickNum(m, ["counterexamples", "counterexamples_stored", "counterexamples_found", "immune_items"]);
  if (counterexamples != null) out.push({ label: "Counterexamples", value: counterexamples, sub: "immune deposits", accent: "text-amber-400" });

  return out;
}

function fmtDurationSec(v: number): string {
  if (v < 60) return `${Math.round(v)}s`;
  if (v < 3600) return `${Math.floor(v / 60)}m ${Math.round(v % 60)}s`;
  return `${(v / 3600).toFixed(1)}h`;
}

function pickNum(m: Record<string, number>, keys: string[]): number | null {
  for (const k of keys) {
    if (m[k] != null) return m[k];
  }
  return null;
}

/* --------------------------- report body card ------------------------------ */

function ReportBodyCard({ markdown }: { markdown: string | null }) {
  const blocks = useMemo(() => (markdown ? parseMarkdown(markdown) : []), [markdown]);
  const sections = useMemo(
    () =>
      blocks
        .map((b, i) => ({ b, i }))
        .filter(({ b }) => b.kind === "h" && b.level <= 2)
        .map(({ b, i }) => ({ id: `report-sec-${i}`, text: b.kind === "h" ? b.text : "" })),
    [blocks]
  );

  if (!markdown) {
    return (
      <Card>
        <CardTitle>Full report</CardTitle>
        <EmptyState title="Report content unavailable" hint="The run is marked complete but no markdown body was stored — try the JSON export." />
      </Card>
    );
  }

  return (
    <Card>
      <CardTitle
        right={
          sections.length >= 2 ? (
            <span className="hidden items-center gap-1.5 text-[11px] text-muted md:flex">
              <List size={12} /> {sections.length} sections
            </span>
          ) : null
        }
      >
        Full report
      </CardTitle>
      {sections.length >= 2 && (
        <div className="mb-4 flex flex-wrap gap-1.5 border-b border-line pb-4">
          {sections.map((s) => (
            <button
              key={s.id}
              onClick={() => document.getElementById(s.id)?.scrollIntoView({ behavior: "smooth", block: "start" })}
              className="rounded-md border border-line bg-lab-2 px-2.5 py-1 font-mono text-[10.5px] text-muted transition-colors hover:border-verification/50 hover:text-verification"
            >
              {s.text}
            </button>
          ))}
        </div>
      )}
      <div className="max-h-[75vh] overflow-y-auto pr-2">
        <RenderBlocks blocks={blocks} />
      </div>
    </Card>
  );
}

/* ------------------------- local markdown renderer ------------------------- */

type Block =
  | { kind: "h"; level: number; text: string }
  | { kind: "p"; text: string }
  | { kind: "ul"; items: { text: string; depth: number }[] }
  | { kind: "quote"; lines: string[] }
  | { kind: "hr" }
  | { kind: "table"; header: string[]; rows: string[][] };

function isBlockStart(raw: string): boolean {
  const t = raw.trim();
  if (!t) return true;
  return (
    /^#{1,6}\s/.test(t) ||
    t.startsWith("|") ||
    /^\s*[-*]\s/.test(raw) ||
    t.startsWith(">") ||
    /^(-{3,}|\*{3,}|_{3,})$/.test(t)
  );
}

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

function parseMarkdown(md: string): Block[] {
  const lines = md.split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const t = line.trim();
    if (!t) {
      i++;
      continue;
    }

    const heading = t.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      blocks.push({ kind: "h", level: heading[1].length, text: heading[2] });
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) {
      blocks.push({ kind: "hr" });
      i++;
      continue;
    }

    // table: pipe row followed by a |---|---| separator
    if (t.startsWith("|") && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]) && lines[i + 1].includes("-")) {
      const header = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const row = splitRow(lines[i]);
        while (row.length < header.length) row.push("");
        rows.push(row);
        i++;
      }
      blocks.push({ kind: "table", header, rows });
      continue;
    }

    if (/^\s*[-*]\s/.test(line)) {
      const items: { text: string; depth: number }[] = [];
      while (i < lines.length && /^\s*[-*]\s/.test(lines[i])) {
        const m = lines[i].match(/^(\s*)[-*]\s+(.*)$/);
        if (!m) break;
        items.push({ text: m[2].trim(), depth: m[1].length >= 2 ? 1 : 0 });
        i++;
      }
      blocks.push({ kind: "ul", items });
      continue;
    }

    if (t.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quote.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push({ kind: "quote", lines: quote });
      continue;
    }

    // paragraph: consume consecutive plain lines
    const para: string[] = [];
    while (i < lines.length && !isBlockStart(lines[i])) {
      para.push(lines[i].trim());
      i++;
    }
    blocks.push({ kind: "p", text: para.join(" ") });
  }
  return blocks;
}

function RenderBlocks({ blocks }: { blocks: Block[] }) {
  return (
    <div>
      {blocks.map((b, i) => {
        switch (b.kind) {
          case "h": {
            if (b.level === 1) {
              return (
                <h2
                  key={i}
                  id={`report-sec-${i}`}
                  className="mb-3 mt-7 flex items-center gap-2.5 text-[16px] font-semibold tracking-wide text-slate-100 first:mt-0"
                >
                  <span className="h-4 w-1 shrink-0 rounded-sm bg-evolution" />
                  <Inline text={b.text} />
                </h2>
              );
            }
            if (b.level === 2) {
              return (
                <h3
                  key={i}
                  id={`report-sec-${i}`}
                  className="mb-2.5 mt-6 flex items-center gap-2.5 text-[14px] font-semibold text-slate-100"
                >
                  <span className="h-3.5 w-1 shrink-0 rounded-sm bg-verification/70" />
                  <Inline text={b.text} />
                </h3>
              );
            }
            return (
              <h4 key={i} id={`report-sec-${i}`} className="mb-2 mt-4 text-[12px] font-semibold uppercase tracking-[0.14em] text-muted">
                <Inline text={b.text} />
              </h4>
            );
          }
          case "p":
            return (
              <p key={i} className="my-2.5 text-[13px] leading-relaxed text-slate-300">
                <Inline text={b.text} />
              </p>
            );
          case "ul":
            return (
              <ul key={i} className="my-2.5 space-y-1.5">
                {b.items.map((it, j) => (
                  <li
                    key={j}
                    className={`flex gap-2.5 text-[13px] leading-relaxed text-slate-300 ${it.depth ? "ml-6" : ""}`}
                  >
                    <span className={`mt-[7px] h-1 w-1 shrink-0 rounded-full ${it.depth ? "bg-slate-500" : "bg-evolution"}`} />
                    <span className="min-w-0">
                      <Inline text={it.text} />
                    </span>
                  </li>
                ))}
              </ul>
            );
          case "quote":
            return (
              <blockquote
                key={i}
                className="my-3 rounded-r-lg border-l-2 border-intelligence/60 bg-intelligence/5 px-4 py-2.5 text-[12.5px] leading-relaxed text-slate-300"
              >
                {b.lines.map((l, j) => (
                  <div key={j}>
                    <Inline text={l} />
                  </div>
                ))}
              </blockquote>
            );
          case "hr":
            return <hr key={i} className="my-6 border-line" />;
          case "table":
            return (
              <div key={i} className="my-3.5">
                <Table head={b.header}>
                  {b.rows.map((row, ri) => (
                    <tr key={ri} className="transition-colors hover:bg-lab-2/60">
                      {row.map((cell, ci) => (
                        <td key={ci} className="px-3.5 py-2 align-top text-slate-300">
                          <Inline text={cell} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </Table>
              </div>
            );
          default:
            return null;
        }
      })}
    </div>
  );
}

/** Inline formatting: **bold** and `code` — everything else passes through. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (/^\*\*[^*]+\*\*$/.test(p)) {
          return (
            <strong key={i} className="font-semibold text-slate-100">
              {p.slice(2, -2)}
            </strong>
          );
        }
        if (/^`[^`]+`$/.test(p)) {
          return (
            <code
              key={i}
              className="rounded border border-line bg-lab-2 px-1.5 py-0.5 font-mono text-[11.5px] text-verification"
            >
              {p.slice(1, -1)}
            </code>
          );
        }
        return <span key={i}>{p}</span>;
      })}
    </>
  );
}

function PageSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton lines={2} />
      <div className="h-[110px] animate-pulse rounded-xl bg-lab" />
      <div className="h-[420px] animate-pulse rounded-xl bg-lab" />
    </div>
  );
}
