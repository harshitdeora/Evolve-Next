"use client";
// Configure the night shift: presets, full run config, objective weights, summary.
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  BrainCircuit, ChevronLeft, Cpu, Dna, FlaskConical, Gauge, Hash,
  Loader2, Moon, Play, RefreshCw, Rocket, Sigma, Timer, Zap,
} from "lucide-react";
import {
  Badge, Button, Card, CardTitle, EmptyState, ErrorState, Input, Mono,
  PageHeader, Skeleton, Toggle,
} from "@/components/ui/kit";
import { api } from "@/lib/api";
import { setActiveRunId } from "@/lib/runs";
import type { RepoAnalysis, RunConfig } from "@/lib/types";

// Numeric fields with backend validation ranges (schemas.py RunConfig).
type NumericKey =
  | "duration_minutes"
  | "population_size"
  | "workers"
  | "max_generations"
  | "max_candidates"
  | "cpu_budget_minutes"
  | "mem_budget_mb"
  | "ai_budget_tokens"
  | "experiment_timeout_s";

const NUM_FIELDS: {
  key: NumericKey; label: string; hint: string; min: number; max: number;
}[] = [
  { key: "duration_minutes", label: "duration_minutes", hint: "wall-clock budget for the shift", min: 1, max: 720 },
  { key: "population_size", label: "population_size", hint: "variants alive per island generation", min: 2, max: 60 },
  { key: "workers", label: "workers", hint: "parallel benchmark subprocesses", min: 1, max: 16 },
  { key: "max_generations", label: "max_generations", hint: "evolution loop ceiling", min: 1, max: 200 },
  { key: "max_candidates", label: "max_candidates", hint: "total variants the run may create", min: 4, max: 2000 },
  { key: "cpu_budget_minutes", label: "cpu_budget_minutes", hint: "total CPU time allowed across all candidates", min: 1, max: 1440 },
  { key: "mem_budget_mb", label: "mem_budget_mb", hint: "memory ceiling per sandboxed experiment", min: 128, max: 65536 },
  { key: "ai_budget_tokens", label: "ai_budget_tokens", hint: "0 = deterministic local agents only", min: 0, max: 10_000_000 },
  { key: "experiment_timeout_s", label: "experiment_timeout_s", hint: "per-benchmark hard timeout", min: 10, max: 3600 },
];

const OBJECTIVES = [
  { key: "time", label: "time", hint: "median execution time" },
  { key: "memory", label: "memory", hint: "peak allocation" },
  { key: "reliability", label: "reliability", hint: "robustness under adversarial inputs" },
  { key: "maintainability", label: "maintainability", hint: "readability / patch size" },
  { key: "scalability", label: "scalability", hint: "scaling slope with input size" },
] as const;

const QUICK_FIELDS: Record<NumericKey, string> = {
  duration_minutes: "6", population_size: "10", workers: "3",
  max_generations: "10", max_candidates: "60", cpu_budget_minutes: "60",
  mem_budget_mb: "2048", ai_budget_tokens: "0", experiment_timeout_s: "60",
};

const OVERNIGHT_FIELDS: Record<NumericKey, string> = {
  duration_minutes: "360", population_size: "30", workers: "4",
  max_generations: "100", max_candidates: "600", cpu_budget_minutes: "720",
  mem_budget_mb: "4096", ai_budget_tokens: "0", experiment_timeout_s: "120",
};

type PresetKey = "quick" | "overnight" | "custom";

export default function ConfigurePage() {
  return (
    <Suspense fallback={<Skeleton lines={8} />}>
      <ConfigureInner />
    </Suspense>
  );
}

function ConfigureInner() {
  const router = useRouter();
  const search = useSearchParams();
  const url = search.get("url");

  const [preset, setPreset] = useState<PresetKey>("quick");
  const [fields, setFields] = useState<Record<NumericKey, string>>({ ...QUICK_FIELDS });
  const [targets, setTargets] = useState("auto");
  const [objectives, setObjectives] = useState<Record<string, number>>({
    time: 1.0, memory: 1.0, reliability: 0.6, maintainability: 0.5, scalability: 0.5,
  });
  const [requireFormalVerification, setRequireFormalVerification] = useState(false);
  const [reuseMemory, setReuseMemory] = useState(true);
  const [draftPr, setDraftPr] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [repoInfo, setRepoInfo] = useState<RepoAnalysis | null>(null);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [probing, setProbing] = useState(true);
  const [probeTick, setProbeTick] = useState(0);

  // Pre-flight probe: confirm the URL still analyzes before allowing a run.
  useEffect(() => {
    if (!url) return;
    let stop = false;
    setProbing(true);
    setRepoError(null);
    api.analyzeRepo(url)
      .then((res) => {
        if (stop) return;
        if (!res.ok) {
          setRepoInfo(null);
          setRepoError(res.error?.message ?? "Repository analysis failed.");
        } else {
          setRepoInfo(res);
        }
      })
      .catch((e) => {
        if (!stop) setRepoError(e instanceof Error ? e.message : "Repository probe failed.");
      })
      .finally(() => {
        if (!stop) setProbing(false);
      });
    return () => { stop = true; };
  }, [url, probeTick]);

  const startBlocked = starting || probing || repoError != null;

  const applyPreset = (key: PresetKey) => {
    setPreset(key);
    setFields({ ...(key === "overnight" ? OVERNIGHT_FIELDS : QUICK_FIELDS) });
  };

  const setField = (key: NumericKey, value: string) => {
    setFields((prev) => ({ ...prev, [key]: value }));
    setPreset("custom");
  };

  const setToggle = (fn: (v: boolean) => void) => (v: boolean) => {
    fn(v);
    setPreset("custom");
  };

  const num = (key: NumericKey) => {
    const n = Number(fields[key]);
    return Number.isFinite(n) ? n : 0;
  };
  const clamp = (key: NumericKey) => {
    const f = NUM_FIELDS.find((x) => x.key === key)!;
    return Math.min(f.max, Math.max(f.min, Math.round(num(key))));
  };

  const start = async () => {
    if (!url) return;
    setStarting(true);
    setError(null);
    try {
      const config: RunConfig = {
        preset,
        duration_minutes: clamp("duration_minutes"),
        population_size: clamp("population_size"),
        workers: clamp("workers"),
        max_generations: clamp("max_generations"),
        max_candidates: clamp("max_candidates"),
        cpu_budget_minutes: clamp("cpu_budget_minutes"),
        mem_budget_mb: clamp("mem_budget_mb"),
        ai_budget_tokens: clamp("ai_budget_tokens"),
        experiment_timeout_s: clamp("experiment_timeout_s"),
        targets: targets.trim() || "auto",
        objectives: { ...objectives },
        require_formal_verification: requireFormalVerification,
        reuse_memory: reuseMemory,
        draft_pr: draftPr,
      };
      const res = await api.createRun(url, null, config);
      // Start Evolution = create AND start the real durable backend workflow
      await api.control(res.run_id, "start");
      setActiveRunId(res.run_id);
      router.push(`/dashboard/${res.run_id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Run creation failed.");
    } finally {
      setStarting(false);
    }
  };

  if (!url) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader title="Configure night shift" />
        <EmptyState
          title="No repository selected"
          hint="Connect and analyze a repository first — the configuration needs a validated repo URL to snapshot and benchmark."
          action={
            <Link href="/connect">
              <Button variant="primary"><FlaskConical size={15} /> Connect a repository</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const candidatesPerGen =
    clamp("max_generations") > 0
      ? Math.round(clamp("max_candidates") / clamp("max_generations"))
      : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Configure night shift"
        subtitle="Every parameter below is passed to the durable worker. Presets give you a known-good starting point; tweaking any value marks the run as custom."
      />

      {/* repo strip */}
      <div className="rounded-xl border border-line bg-lab px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            {probing ? (
              <>
                <Loader2 size={14} className="animate-spin text-muted" />
                <span className="text-[12.5px] text-muted">probing repository…</span>
              </>
            ) : repoInfo ? (
              <>
                <Badge color="green">repository ready</Badge>
                <Mono className="text-[13px] font-semibold text-slate-100">{repoInfo.name}</Mono>
                <AccessBadge access={repoInfo.access} />
                <Mono className="truncate text-[11px] text-slate-500">{url}</Mono>
              </>
            ) : (
              <>
                <Badge color="red">repository unverified</Badge>
                <Mono className="truncate text-[11.5px] text-slate-500">{url}</Mono>
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="ghost"
              disabled={probing}
              onClick={() => setProbeTick((t) => t + 1)}
              title="re-run the repository probe"
            >
              <RefreshCw size={13} className={probing ? "animate-spin" : ""} /> Re-probe
            </Button>
            <Link href="/connect">
              <Button variant="ghost"><ChevronLeft size={14} /> Change repository</Button>
            </Link>
          </div>
        </div>
        {repoError && (
          <div className="mt-3">
            <ErrorState message={repoError} />
          </div>
        )}
        {repoInfo && repoInfo.access === "private-unsupported" && (
          <div className="mt-3 rounded-lg border border-immune/30 bg-immune/5 px-3.5 py-2.5 text-[12px] leading-relaxed text-slate-300">
            This repository is private. Without a server-side GITHUB_TOKEN the engine cannot create
            an immutable snapshot — starting the shift will fail with the upstream message.
          </div>
        )}
      </div>

      {/* presets */}
      <div className="grid gap-4 md:grid-cols-2">
        <PresetCard
          active={preset === "quick"}
          onClick={() => applyPreset("quick")}
          icon={<Zap size={16} className="text-amber-400" />}
          title="Quick test run"
          timing="~6 minutes · 10 generations"
          description="Fast end-to-end validation of the full pipeline: discovery, baseline, mutation, verification, selection and report. Ideal before committing to a long shift."
          bullets={["60 candidates across 10 generations", "3 workers, 2 GB sandbox ceiling", "zero AI tokens — deterministic agents"]}
        />
        <PresetCard
          active={preset === "overnight"}
          onClick={() => applyPreset("overnight")}
          icon={<Moon size={16} className="text-intelligence" />}
          title="Six-hour overnight shift"
          timing="360 minutes · 100 generations"
          description="Deep overnight exploration with larger populations, higher sandbox ceilings and checkpointed recovery so the shift survives crashes unattended."
          bullets={["600 candidates across 100 generations", "4 workers, 4 GB sandbox ceiling", "120 s per-experiment hard timeout"]}
        />
      </div>

      {preset === "custom" && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-2.5 text-[12px] text-amber-400">
          Custom configuration — preset values were modified. The engine accepts any value within
          validated ranges; invalid values are clamped at start.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* numeric parameters */}
        <Card>
          <CardTitle right={<Gauge size={14} className="text-muted" />}>Run parameters</CardTitle>
          <div className="space-y-2.5">
            {NUM_FIELDS.map((f) => (
              <div
                key={f.key}
                className="flex items-center justify-between gap-3 rounded-lg border border-line bg-lab-2 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="font-mono text-[12px] text-slate-200">{f.label}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-muted">{f.hint}</div>
                </div>
                <div className="w-[110px] shrink-0">
                  <Input
                    type="number"
                    mono
                    value={fields[f.key]}
                    onChange={(v) => setField(f.key, v)}
                    className="px-3 py-2 text-right font-mono text-[13px]"
                  />
                </div>
              </div>
            ))}
            <div className="rounded-lg border border-line bg-lab-2 px-3.5 py-2.5">
              <div className="font-mono text-[12px] text-slate-200">targets</div>
              <div className="mt-0.5 text-[11px] leading-snug text-muted">
                &quot;auto&quot; lets the Scout agent discover hot functions, or list comma-separated
                function names
              </div>
              <div className="mt-2">
                <Input mono value={targets} onChange={setTargets} placeholder="auto" />
              </div>
            </div>
          </div>
        </Card>

        {/* objectives + toggles */}
        <div className="space-y-4">
          <Card>
            <CardTitle right={<Sigma size={14} className="text-muted" />}>
              Objective weights
            </CardTitle>
            <div className="space-y-3">
              {OBJECTIVES.map((o) => (
                <div key={o.key}>
                  <div className="flex items-center justify-between text-[12.5px]">
                    <span className="text-slate-300">{o.label}</span>
                    <Mono className="text-evolution">{objectives[o.key].toFixed(1)}</Mono>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.1}
                    value={objectives[o.key]}
                    aria-label={`objective weight: ${o.label}`}
                    onChange={(e) => {
                      setObjectives((prev) => ({ ...prev, [o.key]: Number(e.target.value) }));
                      setPreset("custom");
                    }}
                    className="mt-1.5 w-full accent-emerald-500"
                  />
                  <div className="mt-0.5 text-[10.5px] text-slate-600">{o.hint}</div>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardTitle>Policies</CardTitle>
            <div className="space-y-2.5">
              <Toggle
                checked={requireFormalVerification}
                onChange={setToggle(setRequireFormalVerification)}
                label="Require formal verification"
                hint="Selected variants must also pass z3 equivalence checks where the modeled domain supports them"
              />
              <Toggle
                checked={reuseMemory}
                onChange={setToggle(setReuseMemory)}
                label="Reuse evolutionary memory"
                hint="Seed strategy rewards and immune memory from prior runs on this repository"
              />
              <Toggle
                checked={draftPr}
                onChange={setToggle(setDraftPr)}
                label="Prepare draft pull request"
                hint="Generate a PR proposal (patch + description) at the end of the run — never auto-merged"
              />
            </div>
          </Card>
        </div>
      </div>

      {/* resource profile + summary */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle right={<Cpu size={14} className="text-evolution" />}>
            Estimated resource profile
          </CardTitle>
          <div className="space-y-2">
            <ResRow icon={<Timer size={13} className="text-amber-400" />} label="wall-clock budget" value={`${clamp("duration_minutes")} min`} />
            <ResRow icon={<Cpu size={13} className="text-evolution" />} label="cpu budget" value={`${clamp("cpu_budget_minutes")} min across ${clamp("workers")} worker(s)`} />
            <ResRow icon={<Hash size={13} className="text-verification" />} label="memory ceiling" value={`${clamp("mem_budget_mb")} MB per sandboxed experiment`} />
            <ResRow icon={<BrainCircuit size={13} className="text-intelligence" />} label="ai budget" value={clamp("ai_budget_tokens") > 0 ? `${clamp("ai_budget_tokens")} tokens` : "0 tokens — local deterministic agents only"} />
            <ResRow icon={<Dna size={13} className="text-evolution" />} label="search budget" value={`${clamp("max_candidates")} candidates ≈ ${candidatesPerGen}/generation over ${clamp("max_generations")} generations`} />
            <ResRow icon={<Gauge size={13} className="text-slate-400" />} label="per-experiment timeout" value={`${clamp("experiment_timeout_s")} s`} />
          </div>
        </Card>

        <Card>
          <CardTitle right={<Rocket size={14} className="text-evolution" />}>
            Summary
          </CardTitle>
          <div className="max-h-[240px] space-y-1.5 overflow-y-auto pr-1 text-[12.5px]">
            <SummaryRow label="repository" value={url} mono />
            <SummaryRow label="preset" value={preset} mono />
            <SummaryRow label="duration_minutes" value={String(clamp("duration_minutes"))} mono />
            <SummaryRow label="population_size" value={String(clamp("population_size"))} mono />
            <SummaryRow label="workers" value={String(clamp("workers"))} mono />
            <SummaryRow label="max_generations" value={String(clamp("max_generations"))} mono />
            <SummaryRow label="max_candidates" value={String(clamp("max_candidates"))} mono />
            <SummaryRow label="cpu_budget_minutes" value={String(clamp("cpu_budget_minutes"))} mono />
            <SummaryRow label="mem_budget_mb" value={String(clamp("mem_budget_mb"))} mono />
            <SummaryRow label="ai_budget_tokens" value={String(clamp("ai_budget_tokens"))} mono />
            <SummaryRow label="experiment_timeout_s" value={String(clamp("experiment_timeout_s"))} mono />
            <SummaryRow label="targets" value={targets.trim() || "auto"} mono />
            {OBJECTIVES.map((o) => (
              <SummaryRow key={o.key} label={`objective:${o.key}`} value={objectives[o.key].toFixed(1)} mono />
            ))}
            <SummaryRow label="require_formal_verification" value={requireFormalVerification ? "on" : "off"} mono />
            <SummaryRow label="reuse_memory" value={reuseMemory ? "on" : "off"} mono />
            <SummaryRow label="draft_pr" value={draftPr ? "on" : "off"} mono />
          </div>
          <div className="mt-4 border-t border-line pt-4">
            {error && <div className="mb-3"><ErrorState message={error} /></div>}
            <Button
              variant="primary"
              disabled={startBlocked}
              onClick={() => void start()}
              className="w-full bg-evolution px-5 py-3 text-[14.5px] font-semibold text-midnight hover:bg-emerald-400"
            >
              {starting ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
              {starting ? "Creating run…" : "Start Evolution"}
            </Button>
            <p className="mt-2 text-center text-[11px] text-muted">
              Launches a detached durable worker. You can close this tab — the shift keeps running.
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}

function AccessBadge({ access }: { access: RepoAnalysis["access"] }) {
  if (access === "demo") return <Badge color="green">access: demo</Badge>;
  if (access === "public") return <Badge color="blue">access: public</Badge>;
  return <Badge color="red">access: private-unsupported</Badge>;
}

function PresetCard({
  active, onClick, icon, title, timing, description, bullets,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  timing: string;
  description: string;
  bullets: string[];
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-xl border p-5 text-left transition-colors ${
        active
          ? "border-evolution/50 bg-evolution/5"
          : "border-line bg-lab hover:border-slate-500 hover:bg-lab-2"
      }`}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          {icon}
          <span className="text-[14px] font-semibold text-slate-100">{title}</span>
        </div>
        <span
          className={`h-3.5 w-3.5 rounded-full border ${
            active ? "border-evolution bg-evolution" : "border-slate-600"
          }`}
        />
      </div>
      <div className="mt-1.5 font-mono text-[12px] text-evolution">{timing}</div>
      <p className="mt-2 text-[12px] leading-relaxed text-muted">{description}</p>
      <ul className="mt-2.5 space-y-1">
        {bullets.map((b) => (
          <li key={b} className="flex items-start gap-1.5 text-[11.5px] text-slate-400">
            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-slate-600" />{b}
          </li>
        ))}
      </ul>
    </button>
  );
}

function ResRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-lab-2 px-3.5 py-2.5">
      <span className="flex items-center gap-2 text-[12px] text-muted">{icon}{label}</span>
      <span className="text-right font-mono text-[11.5px] text-slate-200">{value}</span>
    </div>
  );
}

function SummaryRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line/50 pb-1.5">
      <span className="shrink-0 text-[11.5px] text-slate-600">{label}</span>
      <span className={`min-w-0 truncate text-right text-[12px] text-slate-300 ${mono ? "font-mono text-[11.5px]" : ""}`}>
        {value}
      </span>
    </div>
  );
}
