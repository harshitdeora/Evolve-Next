"use client";
// App shell: left navigation sidebar + top run-status bar for all engine pages.
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity, ArrowLeftRight, BookOpen, BrainCircuit, Dna,
  FileText, FlaskConical, GitPullRequest, History, LayoutDashboard,
  Radar, Settings, ShieldCheck, Sigma, Timer,
} from "lucide-react";
import { BrandMark } from "@/components/DnaLogo";
import { useActiveRun, useRun } from "@/lib/runs";
import { Badge, statusBadgeColor } from "@/components/ui/kit";

const NAV = [
  { href: "/dashboard", label: "Command Center", icon: LayoutDashboard, group: "Live" },
  { href: "/laboratory", label: "Evolution Lab", icon: FlaskConical, group: "Live" },
  { href: "/universes", label: "Parallel Universes", icon: ArrowLeftRight, group: "Live" },
  { href: "/immune", label: "Immune System", icon: ShieldCheck, group: "Verification" },
  { href: "/verification", label: "Formal Verification", icon: Sigma, group: "Verification" },
  { href: "/pareto", label: "Pareto Explorer", icon: Radar, group: "Intelligence" },
  { href: "/strategies", label: "Strategy Analytics", icon: BrainCircuit, group: "Intelligence" },
  { href: "/workloads", label: "Workload Analysis", icon: Timer, group: "Intelligence" },
  { href: "/memory", label: "Evolutionary Memory", icon: BookOpen, group: "Knowledge" },
  { href: "/report", label: "Morning Report", icon: FileText, group: "Knowledge" },
  { href: "/pull-request", label: "Draft Pull Request", icon: GitPullRequest, group: "Knowledge" },
  { href: "/history", label: "Run History", icon: History, group: "System" },
  { href: "/settings", label: "Settings", icon: Settings, group: "System" },
];

const GROUPS = ["Live", "Verification", "Intelligence", "Knowledge", "System"];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { activeId, runs } = useActiveRun();
  const { run } = useRun(activeId);

  return (
    <div className="flex min-h-screen bg-grid">
      {/* sidebar */}
      <aside className="sticky top-0 flex h-screen w-[248px] shrink-0 flex-col border-r border-line bg-lab/60 backdrop-blur">
        <Link href="/" className="block px-5 pb-5 pt-6">
          <BrandMark />
        </Link>
        <nav className="flex-1 overflow-y-auto px-3 pb-4">
          {GROUPS.map((group) => (
            <div key={group} className="mb-3">
              <div className="px-2.5 pb-1.5 pt-2 text-[9.5px] font-semibold uppercase tracking-[0.22em] text-slate-600">
                {group}
              </div>
              {NAV.filter((n) => n.group === group).map((item) => {
                const active = pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`mb-0.5 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] transition-colors ${
                      active
                        ? "bg-evolution/10 text-evolution border border-evolution/25"
                        : "border border-transparent text-muted hover:bg-lab-2 hover:text-slate-200"
                    }`}
                  >
                    <Icon size={15} strokeWidth={active ? 2.2 : 1.8} />
                    {item.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="border-t border-line px-4 py-3">
          <Link
            href="/connect"
            className="flex items-center justify-center gap-2 rounded-lg bg-evolution px-3 py-2 text-[12.5px] font-semibold text-midnight hover:bg-emerald-400"
          >
            <Dna size={14} /> Start a Night Shift
          </Link>
        </div>
      </aside>

      {/* main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* top status bar */}
        <header className="sticky top-0 z-20 flex h-12 items-center justify-between gap-4 border-b border-line bg-midnight/80 px-5 backdrop-blur">
          <div className="flex min-w-0 items-center gap-3 text-[12px]">
            <Activity size={14} className="shrink-0 text-evolution" />
            <span className="shrink-0 text-muted">Active run:</span>
            {run ? (
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="truncate font-mono text-[11.5px] text-slate-200">
                  {run.repo_name}@{run.branch}
                </span>
                <Badge color={statusBadgeColor(run.status)}>
                  {run.status === "running" && (
                    <span className="h-1.5 w-1.5 rounded-full bg-evolution animate-pulse-dot" />
                  )}
                  {run.status}
                </Badge>
                {run.status === "running" && (
                  <span className="shrink-0 font-mono text-[11px] text-muted">
                    gen {run.generation} · phase {run.phase}
                  </span>
                )}
              </span>
            ) : (
              <span className="text-slate-600">no run selected</span>
            )}
          </div>
          <div className="hidden items-center gap-2 text-[11px] text-slate-600 md:flex">
            <span>{runs.length} run(s) in database</span>
            <span className="text-slate-700">·</span>
            <span className="font-mono">Discover · Mutate · Compete · Verify · Learn · Evolve</span>
          </div>
        </header>
        <main className="min-w-0 flex-1 px-6 py-6">{children}</main>
      </div>
    </div>
  );
}
