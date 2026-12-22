"use client";
// Connect a repository: URL analysis, demo-repo shortcut, access-mode disclosure.
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight, CheckCircle2, CircleDot, FlaskConical, GitBranch,
  Github, Info, Link2, Loader2, Lock, ShieldCheck, Terminal,
} from "lucide-react";
import {
  Badge, Button, Card, CardTitle, Mono, PageHeader, Skeleton,
} from "@/components/ui/kit";
import { api } from "@/lib/api";
import type { RepoAnalysis } from "@/lib/types";

const DEMO_KEY = "demo:dataforge";

export default function ConnectPage() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<RepoAnalysis | null>(null);

  const analyze = async (target: string) => {
    const trimmed = target.trim();
    if (!trimmed) {
      setError("Repository URL is required");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.analyzeRepo(trimmed);
      if (!res.ok) {
        setAnalysis(null);
        setError(res.error?.message ?? "Repository analysis failed.");
      } else {
        setAnalysis(res);
      }
    } catch (e) {
      setAnalysis(null);
      setError(e instanceof Error ? e.message : "Analysis request failed.");
    } finally {
      setLoading(false);
    }
  };

  const useDemo = () => {
    setUrl(DEMO_KEY);
    void analyze(DEMO_KEY);
  };

  const canContinue = analysis?.source === "demo";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Connect repository"
        subtitle="Inspect GitHub repository metadata or run the bundled demo. GitHub repository execution is being isolated and is currently unavailable."
      />
      <div className="rounded-xl border border-verification/40 bg-lab-2 px-5 py-4 text-sm text-slate-200">
        To optimize a supported file from a public GitHub repository, open the restricted repository lab.
        {' '}<a className="text-evolution underline" href="http://localhost:3003">Open repository lab</a>.
        Start it with the local launcher first.
      </div>

      {/* input card */}
      <Card>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void analyze(url);
          }}
          className="space-y-3"
        >
          <label htmlFor="repo-url" className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
            <Link2 size={14} className="text-verification" /> Repository URL
          </label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              id="repo-url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://github.com/username/repository"
              spellCheck={false}
              autoComplete="off"
              className="min-w-0 flex-1 rounded-lg border border-line bg-lab-2 px-4 py-3.5 font-mono text-[14px] text-slate-200 placeholder:text-slate-600 outline-none focus:border-verification"
            />
            <Button
              type="submit"
              variant="primary"
              disabled={loading}
              className="shrink-0 px-5 py-3.5 text-[14px]"
            >
              {loading ? <Loader2 size={16} className="animate-spin" /> : <Github size={16} />}
              {loading ? "Analyzing…" : "Analyze repository"}
            </Button>
          </div>
        </form>

        {/* demo hint */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-intelligence/30 bg-intelligence/5 px-4 py-3">
          <div className="flex items-start gap-2.5">
            <FlaskConical size={15} className="mt-0.5 shrink-0 text-intelligence" />
            <div className="text-[12.5px] leading-relaxed text-slate-300">
              No repo handy? Try the bundled authorised demo repository — enter exactly{" "}
              <Mono className="text-intelligence">{DEMO_KEY}</Mono>{" "}
              <span className="text-muted">(a Python package with real benchmarked bottlenecks)</span>.
            </div>
          </div>
          <Button onClick={useDemo} disabled={loading} className="shrink-0">
            <FlaskConical size={14} /> Use {DEMO_KEY}
          </Button>
        </div>
      </Card>

      {/* loading skeleton */}
      {loading && (
        <Card>
          <CardTitle>Probing repository…</CardTitle>
          <Skeleton lines={6} />
        </Card>
      )}

      {/* error panel */}
      {error && !loading && (
        <div className="space-y-3">
          <div className="flex items-start gap-2.5 rounded-xl border border-immune/40 bg-immune/10 px-5 py-4">
            <Lock size={16} className="mt-0.5 shrink-0 text-immune" />
            <div>
              <div className="text-[13px] font-semibold text-immune">Analysis failed</div>
              <div className="mt-0.5 text-[12.5px] leading-relaxed text-immune/90">{error}</div>
              <div className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
                Supported inputs: public GitHub URLs or a bundled{" "}
                <Mono className="text-intelligence">demo:</Mono> key. Private repositories need a
                GITHUB_TOKEN configured on the server and are never requested from the browser.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* success panel */}
      {analysis && !loading && (
        <div className="space-y-4">
          {/* repository identity */}
          <Card>
            <CardTitle right={<AccessBadge access={analysis.access} />}>
              Repository
            </CardTitle>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-mono text-[16px] font-semibold text-slate-100">{analysis.name}</span>
              {analysis.language && (
                <Badge color="blue"><CircleDot size={11} /> {analysis.language}</Badge>
              )}
              <Badge color="slate">{analysis.source === "demo" ? "bundled demo" : "github"}</Badge>
            </div>
            {analysis.description && (
              <p className="mt-2 max-w-2xl text-[12.5px] leading-relaxed text-muted">{analysis.description}</p>
            )}

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-line bg-lab-2 px-3.5 py-2.5">
                <div className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">Default branch</div>
                <div className="mt-1 flex items-center gap-1.5 font-mono text-[12.5px] text-slate-200">
                  <GitBranch size={13} className="text-verification" /> {analysis.default_branch ?? "—"}
                </div>
              </div>
              <div className="rounded-lg border border-line bg-lab-2 px-3.5 py-2.5">
                <div className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">Latest commit</div>
                <div className="mt-1 truncate font-mono text-[12px] text-slate-200">
                  {analysis.latest_commit?.sha ?? "—"}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-muted">{analysis.latest_commit?.message}</div>
              </div>
            </div>

            {/* branches */}
            <div className="mt-3">
              <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                Branches ({analysis.branches?.length ?? 0})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(analysis.branches ?? []).map((b) => (
                  <span
                    key={b}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                      b === analysis.default_branch
                        ? "border-verification/40 bg-verification/10 text-verification"
                        : "border-line bg-lab-2 text-slate-400"
                    }`}
                  >
                    <GitBranch size={11} /> {b}
                  </span>
                ))}
                {(analysis.branches ?? []).length === 0 && (
                  <span className="text-[12px] text-muted">No branch data returned.</span>
                )}
              </div>
            </div>
          </Card>

          {/* capabilities */}
          {analysis.source === "demo" && <Card>
            <CardTitle right={<span className="text-[11px] text-muted">detected capabilities</span>}>
              Capabilities
            </CardTitle>
            <div className="flex flex-wrap gap-2">
              <CapChip label="python" ok={analysis.capabilities?.python} />
              <CapChip label="pytest" ok={analysis.capabilities?.pytest} />
              <CapChip label="workload" ok={analysis.capabilities?.workload} />
            </div>
            <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
              python = the snapshot is a Python package EVOLVE can execute · pytest = a test suite
              exists for regression gating · workload = benchmark harness can scale input sizes.
            </p>
          </Card>}

          {/* ready panel */}
          {canContinue ? (
            <div className="rounded-xl border border-evolution/40 bg-evolution/5 px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck size={17} className="shrink-0 text-evolution" />
                  <div>
                    <div className="text-[13.5px] font-semibold text-evolution">Repository ready</div>
                    <div className="text-[11.5px] text-muted">
                      Hot-target discovery, benchmarking and verification will run against{" "}
                      <Mono>{analysis.name}</Mono>.
                    </div>
                  </div>
                </div>
                <Button
                  variant="primary"
                  onClick={() => router.push(`/configure?url=${encodeURIComponent(analysis.url)}`)}
                  className="px-5"
                >
                  Continue to configuration <ArrowRight size={15} />
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-immune/40 bg-immune/5 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <Lock size={16} className="shrink-0 text-immune" />
                <div className="text-[12.5px] leading-relaxed text-slate-300">
                  <span className="font-semibold text-immune">Repository execution unavailable.</span> Metadata is available for inspection. The engine currently runs only the bundled demo while isolated execution is being implemented.
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* honest note */}
      <Card>
        <CardTitle right={<Info size={14} className="text-muted" />}>How access works</CardTitle>
        <ul className="space-y-2 text-[12.5px] leading-relaxed text-muted">
          <li className="flex gap-2">
            <Lock size={14} className="mt-0.5 shrink-0 text-amber-400" />
            Connecting a public repository URL never grants write permission. EVOLVE only reads
            metadata and source; it does not push, commit or modify anything on GitHub.
          </li>
          <li className="flex gap-2">
            <Terminal size={14} className="mt-0.5 shrink-0 text-verification" />
            Every run executes against an immutable local snapshot of the default branch taken at
            run start. Proposed improvements surface only as a downloadable patch / draft PR
            proposal for human review.
          </li>
          <li className="flex gap-2">
            <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-evolution" />
            <Mono>demo:dataforge</Mono> is bundled inside this deployment and needs no network
            access or credentials.
          </li>
        </ul>
      </Card>
    </div>
  );
}

function AccessBadge({ access }: { access: RepoAnalysis["access"] }) {
  if (access === "private") return <Badge color="blue"><Lock size={11} /> access: private</Badge>;
  if (access === "demo") return <Badge color="green"><CheckCircle2 size={11} /> access: demo</Badge>;
  if (access === "public") return <Badge color="blue">access: public</Badge>;
  return <Badge color="red"><Lock size={11} /> access: private-unsupported</Badge>;
}

function CapChip({ label, ok }: { label: string; ok: boolean | undefined }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11.5px] ${
        ok
          ? "border-evolution/40 bg-evolution/10 text-evolution"
          : "border-line bg-lab-2 text-slate-500"
      }`}
    >
      {ok ? <CheckCircle2 size={12} /> : <CircleDot size={12} />}
      {label}
      <span className="text-[10px] font-semibold uppercase tracking-wider opacity-80">
        {ok ? "yes" : "no"}
      </span>
    </span>
  );
}
