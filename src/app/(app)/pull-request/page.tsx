"use client";
// Draft Pull Request Review — the Reporter agent's PR proposal: title, body,
// per-file diffs with variant attribution, correctness evidence, and the
// explicit-authorization gate for creating the draft PR on GitHub.
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle, ArrowRight, CheckCircle2, Download, ExternalLink, FileCode2,
  GitBranch, GitPullRequest, Loader2, ShieldCheck,
} from "lucide-react";
import {
  Badge, Button, Card, CardTitle, DiffView, EmptyState, ErrorState, Mono, Select,
  Skeleton,
} from "@/components/ui/kit";
import { api, fmtKb, fmtMs } from "@/lib/api";
import { useActiveRun, useRun } from "@/lib/runs";
import type { PRProposal } from "@/lib/types";

export default function PullRequestPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PrInner />
    </Suspense>
  );
}

function PrInner() {
  const searchParams = useSearchParams();
  const runParam = searchParams.get("run");
  const { activeId, setActive, runs, loading: runsLoading } = useActiveRun();
  const { run } = useRun(activeId);
  const [proposal, setProposal] = useState<PRProposal | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [prError, setPrError] = useState<string | null>(null);
  const appliedParam = useRef<string | null>(null);

  const load = useCallback((id: string) => {
    setLoading(true);
    setNotFound(false);
    setError(null);
    api.prProposal(id)
      .then((p) => setProposal(p))
      .catch((e) => {
        const err = e as Error & { status?: number };
        if (err.status === 404) {
          setNotFound(true);
          setProposal(null);
        } else {
          setProposal(null);
          setError(err.message || "Failed to load PR proposal");
        }
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (runParam && appliedParam.current !== runParam) {
      appliedParam.current = runParam;
      setActive(runParam);
    }
  }, [runParam, setActive]);

  useEffect(() => {
    if (!activeId) return;
    setProposal(null);
    load(activeId);
  }, [activeId, load]);

  const onCreate = useCallback(async () => {
    if (!activeId) return;
    setCreating(true);
    setPrError(null);
    try {
      await api.prCreate(activeId);
      load(activeId);
    } catch (e) {
      setPrError(e instanceof Error ? e.message : "Draft PR creation failed");
    } finally {
      setCreating(false);
    }
  }, [activeId, load]);

  if (!runsLoading && runs.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader />
        <EmptyState
          title="No runs yet — no pull request to review"
          hint="A draft PR proposal (title, body, diffs, correctness evidence) is assembled at the end of a night shift. Connect a repository and run a shift first."
          action={
            <Link href="/connect">
              <Button variant="primary"><GitPullRequest size={14} /> Connect a repository</Button>
            </Link>
          }
        />
      </div>
    );
  }

  if (!activeId || loading) {
    return (
      <div className="space-y-4">
        <PageHeader
          actions={
            runs.length > 0 && activeId && (
              <Select
                value={activeId}
                onChange={(v) => setActive(v)}
                options={runs.map((r) => ({
                  value: r.run_id,
                  label: `${r.repo_name} · ${r.run_id.slice(0, 10)} · ${r.status}`,
                }))}
              />
            )
          }
        />
        <div className="h-[220px] animate-pulse rounded-xl bg-lab" />
        <Skeleton lines={5} />
        <div className="h-[260px] animate-pulse rounded-xl bg-lab" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6">
        <PageHeader
          actions={
            runs.length > 0 && activeId && (
              <Select
                value={activeId}
                onChange={(v) => setActive(v)}
                options={runs.map((r) => ({
                  value: r.run_id,
                  label: `${r.repo_name} · ${r.run_id.slice(0, 10)} · ${r.status}`,
                }))}
              />
            )
          }
        />
        <ErrorState message={error} />
      </div>
    );
  }

  if (notFound || !proposal) {
    return (
      <div className="space-y-6">
        <PageHeader
          actions={
            runs.length > 0 && activeId && (
              <Select
                value={activeId}
                onChange={(v) => setActive(v)}
                options={runs.map((r) => ({
                  value: r.run_id,
                  label: `${r.repo_name} · ${r.run_id.slice(0, 10)} · ${r.status}`,
                }))}
              />
            )
          }
        />
        <EmptyState
          title="PR proposal is prepared at the end of a run"
          hint={
            run && run.status !== "completed" && run.status !== "stopped" && run.status !== "failed"
              ? `This run is still ${run.status}${run.phase ? ` (phase ${run.phase})` : ""} — the Reporter agent assembles the draft pull request once the shift finishes. Check back after completion.`
              : "The Reporter agent assembles the draft pull request — title, body, unified diffs and correctness evidence — when a run finishes. This run has no proposal stored yet."
          }
          action={
            <Link href="/report">
              <Button variant="default"><ArrowRight size={14} /> View morning report</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const evidence = extractEvidence(proposal.body);
  const uniqueVariants = dedupeVariants(proposal.files_changed.flatMap((f) => f.variants));

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          runs.length > 0 && (
            <Select
              value={activeId}
              onChange={(v) => setActive(v)}
              options={runs.map((r) => ({
                value: r.run_id,
                label: `${r.repo_name} · ${r.run_id.slice(0, 10)} · ${r.status}`,
              }))}
            />
          )
        }
      />

      {/* proposal header card */}
      <Card className="animate-rise">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-start gap-2.5">
              <GitPullRequest size={17} strokeWidth={1.8} className="mt-0.5 shrink-0 text-evolution" />
              <h2 className="text-[14.5px] font-semibold leading-snug text-slate-100">{proposal.title}</h2>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px]">
              <Mono className="text-slate-300">{proposal.repo}</Mono>
              <span className="flex flex-wrap items-center gap-1.5 font-mono text-[11.5px]">
                <GitBranch size={12} className="text-slate-500" />
                <span className="text-slate-300">{proposal.base_branch}</span>
                <ArrowRight size={12} className="text-muted" />
                <GitBranch size={12} className="text-evolution" />
                <span className="text-evolution">{proposal.proposal_branch}</span>
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Badge color="slate">{proposal.files_changed.length} file{proposal.files_changed.length === 1 ? "" : "s"} changed</Badge>
            {proposal.patch_available && <Badge color="blue">patch ready</Badge>}
            {proposal.pr_created ? (
              <Badge color="green"><CheckCircle2 size={11} /> pr created</Badge>
            ) : proposal.token_available ? (
              <Badge color="purple">awaiting authorization</Badge>
            ) : (
              <Badge color="amber">token not configured</Badge>
            )}
          </div>
        </div>
        <pre className="mt-4 max-h-96 overflow-y-auto whitespace-pre-wrap rounded-lg border border-line bg-[#0a1220] p-4 font-mono text-[11.5px] leading-[1.65] text-slate-300">
          {proposal.body}
        </pre>
      </Card>

      {/* files changed */}
      <div className="space-y-4">
        {proposal.files_changed.map((f) => (
          <Card key={f.path} className="animate-rise">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <FileCode2 size={14} strokeWidth={1.8} className="shrink-0 text-verification" />
                <Mono className="truncate text-slate-200">{f.path}</Mono>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {f.variants.map((v) => (
                  <span key={v.id} title={`variant ${v.id}`}>
                    <Badge color="purple" className="font-mono text-[10.5px]">
                      {v.strategy} · gen {v.generation} · {fmtMs(v.time_ms)}
                    </Badge>
                  </span>
                ))}
                {f.variants.length === 0 && <Badge color="slate">no variant attribution</Badge>}
              </div>
            </div>
            <DiffView diff={f.diff} maxHeight={300} />
          </Card>
        ))}
        {proposal.files_changed.length === 0 && (
          <Card>
            <CardTitle>Files changed</CardTitle>
            <div className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-[12.5px] text-muted">
              The proposal carries no file diffs — the selected variants produced no net patch.
            </div>
          </Card>
        )}
      </div>

      {/* correctness evidence strip */}
      {(evidence.length > 0 || uniqueVariants.length > 0) && (
        <Card className="animate-rise">
          <CardTitle
            right={
              <Badge color="green"><ShieldCheck size={11} /> evidence-backed</Badge>
            }
          >
            Correctness evidence
          </CardTitle>
          {evidence.length > 0 ? (
            <ul className="space-y-1.5">
              {evidence.map((line, i) => (
                <li key={i} className="flex gap-2.5 text-[13px] leading-relaxed text-slate-300">
                  <ShieldCheck size={14} strokeWidth={1.8} className="mt-0.5 shrink-0 text-evolution" />
                  <span className="min-w-0">{line}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12.5px] leading-relaxed text-muted">
              The proposal body does not carry a dedicated evidence summary — verification details live in
              the full text above and in the report.
            </p>
          )}
          {uniqueVariants.length > 0 && (
            <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-line pt-3.5">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                Measured variants
              </span>
              {uniqueVariants.map((v) => (
                <span key={v.id} title={`variant ${v.id}`}>
                  <Badge color="blue" className="font-mono text-[10.5px]">
                    {v.id.slice(0, 10)} · {fmtMs(v.time_ms)} · {fmtKb(v.mem_kb)}
                  </Badge>
                </span>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* authorization area */}
      <Card className="animate-rise">
        <CardTitle>Authorization</CardTitle>
        {proposal.pr_created ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-evolution/40 bg-evolution/10 px-4 py-3.5">
            <div className="flex items-center gap-2.5 text-[13px] font-medium text-evolution">
              <CheckCircle2 size={16} strokeWidth={1.8} />
              Draft pull request created — awaiting human review on GitHub
            </div>
            {proposal.pr_url && (
              <a
                href={proposal.pr_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-evolution/40 bg-lab-2 px-3 py-1.5 font-mono text-[11.5px] text-evolution transition-colors hover:bg-evolution/10"
              >
                Open pull request <ExternalLink size={12} />
              </a>
            )}
          </div>
        ) : proposal.token_available ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-evolution/30 bg-evolution/5 px-4 py-3.5">
              <div className="min-w-0 text-[13px] leading-relaxed text-slate-200">
                GitHub token detected — creating the draft PR is authorized. EVOLVE will open a{" "}
                <span className="font-semibold text-evolution">draft</span> pull request from{" "}
                <Mono className="text-evolution">{proposal.proposal_branch}</Mono> into{" "}
                <Mono className="text-slate-300">{proposal.base_branch}</Mono>. Nothing is ever merged.
              </div>
              <Button variant="primary" disabled={creating} onClick={onCreate}>
                {creating ? <Loader2 size={14} className="animate-spin" /> : <GitPullRequest size={14} />}
                Create authorized draft PR
              </Button>
            </div>
            {prError && <ErrorState message={prError} />}
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3.5 text-[13px] leading-relaxed text-amber-400">
            <AlertTriangle size={15} strokeWidth={1.8} className="mt-0.5 shrink-0" />
            <span>
              GitHub token not configured in this environment — draft PR creation unavailable.
              Use the patch export below to apply the change manually.
            </span>
          </div>
        )}

        {/* patch export */}
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <a
            href={api.patchUrl(activeId)}
            download
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-lab-2 px-3.5 py-2 text-[13px] font-medium text-slate-200 transition-colors hover:border-slate-500 hover:bg-[#1a2941]"
            title="Download the unified patch for this run"
          >
            <Download size={14} /> Download patch
          </a>
          {!proposal.patch_available && (
            <span className="text-[11.5px] text-muted">patch file not yet generated for this run</span>
          )}
        </div>
      </Card>

      {/* honest footer */}
      <div className="flex items-start gap-2.5 rounded-lg border border-line bg-lab/60 px-4 py-3 text-[11.5px] leading-relaxed text-muted">
        <ShieldCheck size={14} strokeWidth={1.8} className="mt-0.5 shrink-0 text-slate-500" />
        <span>
          EVOLVE never merges automatically. Draft PRs require explicit authorization; recovery never
          creates duplicate branches or pull requests.
        </span>
      </div>
    </div>
  );
}

function PageHeader({ actions }: { actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="flex items-center gap-2.5">
          <GitPullRequest size={18} strokeWidth={1.8} className="text-evolution" />
          <h1 className="text-xl font-semibold text-slate-100">Draft Pull Request Review</h1>
        </div>
        <p className="mt-1.5 max-w-3xl text-[13px] leading-relaxed text-muted">
          The complete change EVOLVE proposes — proposal branch, per-file diffs with variant attribution,
          correctness evidence and the authorization gate. Review everything before it touches GitHub.
        </p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Extract bullet lines from the "Correctness evidence" section of the proposal body. */
function extractEvidence(body: string): string[] {
  const out: string[] = [];
  let inSection = false;
  for (const line of body.split("\n")) {
    const t = line.trim();
    if (/^#{1,6}\s/.test(t)) {
      if (inSection) break;
      inSection = /correctness evidence/i.test(t);
      continue;
    }
    if (inSection && t) {
      if (/^(-{3,}|\*{3,})$/.test(t)) continue; // horizontal rule
      out.push(t.replace(/^[-*]\s+/, "").replace(/\*\*/g, ""));
    }
  }
  return out;
}

function dedupeVariants(
  variants: { id: string; strategy: string; generation: number; time_ms: number; mem_kb: number }[]
): { id: string; strategy: string; generation: number; time_ms: number; mem_kb: number }[] {
  const seen = new Set<string>();
  const out: { id: string; strategy: string; generation: number; time_ms: number; mem_kb: number }[] = [];
  for (const v of variants) {
    if (seen.has(v.id)) continue;
    seen.add(v.id);
    out.push(v);
  }
  return out;
}

function PageSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton lines={2} />
      <div className="h-[220px] animate-pulse rounded-xl bg-lab" />
      <div className="h-[260px] animate-pulse rounded-xl bg-lab" />
    </div>
  );
}
