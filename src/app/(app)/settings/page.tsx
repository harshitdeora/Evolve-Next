"use client";
// Settings & integrations: real runtime probes (no aspirational status), deployment info, security model.
import { useCallback, useEffect, useState } from "react";
import {
  CircleAlert, CircleSlash, Database, Gauge, Lock,
  RefreshCw, ServerCog, ShieldCheck, Timer,
} from "lucide-react";
import {
  Badge, Button, Card, CardTitle, EmptyState, ErrorState, Mono, PageHeader,
  Skeleton, StatCard,
} from "@/components/ui/kit";
import { api } from "@/lib/api";
import type { IntegrationStatus } from "@/lib/types";

type Health = { status: string; version: string; uptime_s: number; db?: string };

const INTEGRATION_BADGE: Record<IntegrationStatus["status"], { color: "green" | "amber" | "red" | "slate"; label: string }> = {
  ok: { color: "green", label: "ok" },
  degraded: { color: "amber", label: "degraded" },
  unavailable: { color: "red", label: "unavailable" },
  not_configured: { color: "slate", label: "not configured" },
};

export default function SettingsPage() {
  const [integrations, setIntegrations] = useState<IntegrationStatus[] | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastProbe, setLastProbe] = useState<Date | null>(null);

  const probe = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    else setRefreshing(true);
    setError(null);
    try {
      const [integrationsRes, healthRes] = await Promise.all([
        api.integrations(),
        api.health().then((h) => h as Health),
      ]);
      setIntegrations(integrationsRes);
      setHealth(healthRes);
      setLastProbe(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Probe request failed.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void probe(true);
    const t = setInterval(() => void probe(false), 15_000);
    return () => clearInterval(t);
  }, [probe]);

  const counts = {
    ok: integrations?.filter((i) => i.status === "ok").length ?? 0,
    degraded: integrations?.filter((i) => i.status === "degraded").length ?? 0,
    unavailable: integrations?.filter((i) => i.status === "unavailable").length ?? 0,
    notConfigured: integrations?.filter((i) => i.status === "not_configured").length ?? 0,
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings and Integrations"
        subtitle="Every status below is a real runtime probe executed at request time — binaries are located, versions queried and connectivity verified. Nothing on this page is aspirational; if something reports degraded, it genuinely is."
        actions={
          <Button variant="default" disabled={refreshing} onClick={() => void probe(false)}>
            <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
            Re-probe now
          </Button>
        }
      />

      {/* status summary */}
      {integrations && integrations.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard label="Operational" value={counts.ok} accent="text-evolution" sub="probes succeeded" />
          <StatCard label="Degraded" value={counts.degraded} accent="text-amber-400" sub="functional with caveats" />
          <StatCard label="Unavailable" value={counts.unavailable} accent="text-immune" sub="present but failing" />
          <StatCard label="Not configured" value={counts.notConfigured} sub="optional, disabled" />
        </div>
      )}

      {error && <ErrorState message={error} />}

      {/* integrations */}
      <Card>
        <CardTitle
          right={
            <span className="text-[11px] text-muted">
              auto-probe every 15s{lastProbe ? ` · last ${lastProbe.toLocaleTimeString()}` : ""}
            </span>
          }
        >
          Integration status
        </CardTitle>
        {loading ? (
          <Skeleton lines={6} />
        ) : integrations && integrations.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2">
            {integrations.map((i) => (
              <IntegrationCard key={i.name} item={i} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="No integrations reported"
            hint="The backend returned an empty probe list — verify the EVOLVE API deployment."
          />
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* deployment information */}
        <Card>
          <CardTitle right={<ServerCog size={14} className="text-muted" />}>
            Deployment information
          </CardTitle>
          {health ? (
            <div className="space-y-2">
              <InfoRow
                icon={<Gauge size={13} className="text-evolution" />}
                label="api health"
                value={health.status}
              />
              <InfoRow
                icon={<ShieldCheck size={13} className="text-verification" />}
                label="version"
                value={health.version}
              />
              <InfoRow
                icon={<Timer size={13} className="text-amber-400" />}
                label="uptime"
                value={fmtUptime(health.uptime_s)}
              />
              <div className="rounded-lg border border-line bg-lab-2 px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-[12px] text-muted">
                  <Database size={13} className="text-verification" /> database path
                </div>
                <div className="mt-1 break-all font-mono text-[11.5px] text-slate-300">
                  {health.db ?? "—"}
                </div>
              </div>
            </div>
          ) : (
            <Skeleton lines={4} />
          )}
        </Card>

        {/* security notes */}
        <Card>
          <CardTitle right={<Lock size={14} className="text-muted" />}>
            Security model
          </CardTitle>
          <ul className="space-y-2.5 text-[12.5px] leading-relaxed text-muted">
            <li className="flex gap-2.5">
              <ShieldCheck size={15} className="mt-0.5 shrink-0 text-evolution" />
              <span>
                Candidate variants execute in a <span className="text-slate-300">resource-limited
                subprocess sandbox</span> — CPU time, memory and process counts enforced via rlimits,
                with per-experiment hard timeouts.
              </span>
            </li>
            <li className="flex gap-2.5">
              <Lock size={15} className="mt-0.5 shrink-0 text-verification" />
              <span>
                The repository <span className="text-slate-300">baseline snapshot is immutable</span>;
                the evolution loop never writes to it and all candidates live in isolated workspaces.
              </span>
            </li>
            <li className="flex gap-2.5">
              <ShieldCheck size={15} className="mt-0.5 shrink-0 text-verification" />
              <span>
                The <span className="text-slate-300">reference test suite is protected</span> — any
                candidate that modifies tests is rejected before benchmarking.
              </span>
            </li>
            <li className="flex gap-2.5">
              <CircleAlert size={15} className="mt-0.5 shrink-0 text-amber-400" />
              <span>
                <span className="text-slate-300">Never auto-merged.</span> Outcomes surface only as a
                draft PR proposal or downloadable patch; a human always reviews and applies changes.
              </span>
            </li>
            <li className="flex gap-2.5">
              <CircleSlash size={15} className="mt-0.5 shrink-0 text-immune" />
              <span>
                <span className="text-slate-300">Secrets never reach the frontend.</span> Tokens such
                as GITHUB_TOKEN are server-side only — see <Mono>.env.example</Mono> for the expected
                configuration surface; this page reads no secret values.
              </span>
            </li>
          </ul>
        </Card>
      </div>
    </div>
  );
}

function IntegrationCard({ item }: { item: IntegrationStatus }) {
  const badge = INTEGRATION_BADGE[item.status] ?? INTEGRATION_BADGE.not_configured;
  return (
    <div className="rounded-lg border border-line bg-lab-2 px-3.5 py-3">
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-200">
            <StatusDot status={item.status} />
            <span className="truncate">{item.name}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-muted">{item.role}</div>
        </div>
        <Badge color={badge.color}>{badge.label}</Badge>
      </div>
      <p className="mt-2 whitespace-pre-wrap break-words text-[11.5px] leading-relaxed text-muted">
        {item.detail}
      </p>
      <div className="mt-2 flex items-start gap-1.5 border-t border-line/60 pt-2 text-[10.5px] text-slate-600">
        <span className="shrink-0 uppercase tracking-[0.12em]">required for</span>
        <span className="min-w-0 break-words text-slate-500">{item.required_for}</span>
      </div>
    </div>
  );
}

function StatusDot({ status }: { status: IntegrationStatus["status"] }) {
  const cls =
    status === "ok" ? "bg-evolution"
    : status === "degraded" ? "bg-amber-400"
    : status === "unavailable" ? "bg-immune"
    : "bg-slate-500";
  return <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${cls}`} />;
}

function InfoRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-lab-2 px-3.5 py-2.5">
      <span className="flex items-center gap-2 text-[12px] text-muted">{icon}{label}</span>
      <span className="font-mono text-[11.5px] text-slate-300">{value}</span>
    </div>
  );
}

function fmtUptime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  return `${m}m ${sec}s`;
}
