"use client";
// Landing page — animated evolutionary lineage, product story, CTAs.
import Link from "next/link";
import {
  ArrowRight, Boxes, BrainCircuit, Dna, GitBranch, ShieldCheck,
  Sigma, Sparkles, Timer, Workflow,
} from "lucide-react";
import { BrandMark } from "@/components/DnaLogo";

function LineageAnimation() {
  // static SVG with CSS animations: baseline -> mutations -> crossover -> selection
  const node = (x: number, y: number, color: string, delay: number, r = 9) => (
    <g key={`${x}-${y}`} style={{ opacity: 0, animation: `rise-in 0.5s ease-out ${delay}s forwards` }}>
      <circle cx={x} cy={y} r={r} fill={color} opacity="0.18" />
      <circle cx={x} cy={y} r={r * 0.62} fill={color} />
    </g>
  );
  const edge = (d: string, delay: number, cls = "") => (
    <path
      d={d}
      fill="none"
      stroke="#10b981"
      strokeOpacity="0.4"
      strokeWidth="1.6"
      className={cls}
      style={{ opacity: 0, animation: `rise-in 0.4s ease-out ${delay}s forwards` }}
    />
  );
  return (
    <svg viewBox="0 0 860 360" className="w-full max-w-3xl">
      <defs>
        <radialGradient id="halo" cx="50%" cy="50%">
          <stop offset="0%" stopColor="#10b981" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="120" cy="180" r="150" fill="url(#halo)" />
      {/* generation columns */}
      {[60, 250, 440, 630, 800].map((x, i) => (
        <text
          key={x}
          x={x}
          y={28}
          textAnchor="middle"
          className="fill-slate-600"
          style={{ fontSize: 10.5, letterSpacing: "0.18em" }}
        >
          {i === 0 ? "BASELINE" : `GEN ${i}`}
        </text>
      ))}
      {[60, 250, 440, 630, 800].map((x, i) => (
        <line key={`l${x}`} x1={x} y1={44} x2={x} y2={340} stroke="#1e2d42" strokeWidth="1" strokeDasharray="3 6"
          style={{ opacity: 0, animation: `rise-in 0.5s ease-out ${i * 0.15}s forwards` }} />
      ))}
      {/* edges: baseline -> gen1 mutations */}
      {edge("M 120 150 C 170 150, 200 110, 250 105", 0.5)}
      {edge("M 120 210 C 170 210, 200 225, 250 230", 0.7)}
      {edge("M 120 180 C 180 180, 200 165, 250 165", 0.6, "edge-flow")}
      {/* gen1 -> gen2: one mutation dies, crossover joins */}
      {edge("M 250 105 C 310 105, 340 90, 440 95", 1.0)}
      {edge("M 250 230 C 310 230, 340 250, 440 255", 1.1)}
      <path d="M 250 105 C 320 105, 360 170, 440 175" fill="none" stroke="#8b5cf6" strokeOpacity="0.55"
        strokeWidth="1.8" strokeDasharray="5 5"
        style={{ opacity: 0, animation: "rise-in 0.5s ease-out 1.25s forwards" }} />
      {/* rejected node */}
      <g style={{ opacity: 0, animation: "rise-in 0.5s ease-out 1.0s forwards" }}>
        <circle cx="360" cy="305" r="8" fill="#ef4444" opacity="0.7" />
        <circle cx="360" cy="305" r="13" fill="none" stroke="#ef4444" strokeOpacity="0.35" />
        <text x="378" y="309" className="fill-immune" style={{ fontSize: 10 }}>rejected · counterexample</text>
      </g>
      <path d="M 250 165 C 300 200, 320 285, 352 300" fill="none" stroke="#ef4444" strokeOpacity="0.35"
        strokeWidth="1.4" strokeDasharray="4 4"
        style={{ opacity: 0, animation: "rise-in 0.5s ease-out 1.15s forwards" }} />
      {/* gen2 -> gen3 survivors */}
      {edge("M 440 95 C 520 95, 550 120, 630 130", 1.6)}
      {edge("M 440 175 C 520 175, 550 165, 630 160", 1.7)}
      {edge("M 440 255 C 520 255, 550 220, 630 205", 1.8)}
      {/* gen3 -> selected */}
      {edge("M 630 130 C 700 130, 730 155, 800 170", 2.2)}
      {edge("M 630 160 C 700 160, 730 165, 800 172", 2.3, "edge-flow")}
      {edge("M 630 205 C 700 205, 730 185, 800 176", 2.4)}
      {/* nodes */}
      {node(120, 150, "#64748b", 0.15, 13)}
      {node(120, 180, "#64748b", 0.2, 13)}
      {node(120, 210, "#64748b", 0.25, 13)}
      {node(250, 105, "#3b82f6", 0.5)}
      {node(250, 165, "#3b82f6", 0.6)}
      {node(250, 230, "#3b82f6", 0.7)}
      {node(440, 95, "#10b981", 1.0)}
      {node(440, 175, "#8b5cf6", 1.25)}
      {node(440, 255, "#10b981", 1.1)}
      {node(630, 130, "#10b981", 1.6)}
      {node(630, 160, "#10b981", 1.7)}
      {node(630, 205, "#10b981", 1.8)}
      {node(800, 172, "#10b981", 2.5, 15)}
      <g style={{ opacity: 0, animation: "rise-in 0.5s ease-out 2.7s forwards" }}>
        <circle cx="800" cy="172" r="24" fill="none" stroke="#10b981" strokeOpacity="0.45" strokeWidth="1.4" />
        <text x="800" y="212" textAnchor="middle" className="fill-evolution" style={{ fontSize: 11 }}>
          selected
        </text>
      </g>
      {/* pulse on selected */}
      <circle cx="800" cy="172" r="30" fill="none" stroke="#10b981" strokeOpacity="0.25">
        <animate attributeName="r" values="18;34;18" dur="3s" repeatCount="indefinite" />
        <animate attributeName="stroke-opacity" values="0.4;0.05;0.4" dur="3s" repeatCount="indefinite" />
      </circle>
    </svg>
  );
}

const FEATURES = [
  {
    icon: Workflow,
    color: "#3b82f6",
    title: "Autonomous bottleneck discovery",
    body: "cProfile runtime evidence, AST complexity analysis and mutation-matchability scoring rank the functions worth evolving — no manual hunting.",
  },
  {
    icon: Dna,
    color: "#10b981",
    title: "Genetic mutation & crossover",
    body: "Populations of real alternative implementations mutate, exchange compatible patches through genetic crossover, and are revalidated in full.",
  },
  {
    icon: ShieldCheck,
    color: "#ef4444",
    title: "Adversarial verification",
    body: "Creator, Adversary and Judge roles: differential testing, Hypoproperty properties, fuzzing and immune-memory replay reject wrong code even when it is fast.",
  },
  {
    icon: BrainCircuit,
    color: "#8b5cf6",
    title: "Persistent evolutionary memory",
    body: "Four memory categories survive restarts and night shifts: evolutionary, immune, strategy and checkpoint memory feed the next run.",
  },
  {
    icon: Sigma,
    color: "#3b82f6",
    title: "Mathematical verification",
    body: "Z3 models a documented subset and searches for counterexamples — UNSAT proves equivalence within the domain, SAT produces the input that breaks it.",
  },
  {
    icon: Timer,
    color: "#f59e0b",
    title: "Predictive workload evolution",
    body: "Verified candidates are simulated against escalating workload scales; scaling curves expose variants that only win on small inputs.",
  },
];

export default function Landing() {
  return (
    <div className="min-h-screen bg-grid">
      {/* nav */}
      <header className="sticky top-0 z-30 border-b border-line/70 bg-midnight/75 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <BrandMark />
          <nav className="hidden items-center gap-7 text-[13px] text-muted md:flex">
            <a href="#product" className="hover:text-slate-200">Product</a>
            <a href="#how" className="hover:text-slate-200">How it works</a>
            <a href="#tech" className="hover:text-slate-200">Technology</a>
            <a href="#integrations" className="hover:text-slate-200">Integrations</a>
            <Link href="/history" className="hover:text-slate-200">Dashboard</Link>
          </nav>
          <Link
            href="/connect"
            className="rounded-lg bg-evolution px-4 py-2 text-[13px] font-semibold text-midnight hover:bg-emerald-400"
          >
            Start a Night Shift
          </Link>
        </div>
      </header>

      {/* hero */}
      <section className="relative mx-auto max-w-6xl px-6 pb-10 pt-16 text-center">
        <div className="mx-auto mb-6 inline-flex items-center gap-2 rounded-full border border-evolution/30 bg-evolution/5 px-4 py-1.5 text-[12px] text-evolution">
          <Sparkles size={13} />
          Night Shift Hackathon 2026 · autonomous software engineering
        </div>
        <h1 className="mx-auto max-w-4xl text-[42px] font-bold leading-[1.12] tracking-tight text-slate-100 md:text-[54px]">
          Your software{" "}
          <span className="text-evolution">evolves</span> while you sleep.
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-[15px] leading-relaxed text-muted">
          EVOLVE is an autonomous software evolution laboratory. It discovers bottlenecks,
          breeds populations of competing implementations, rejects incorrect code with
          adversarial AI, benchmarks what survives and selects through multi-objective
          evolution — from your repository, with executable evidence for every decision.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/connect"
            className="glow-emerald inline-flex items-center gap-2 rounded-xl bg-evolution px-6 py-3 text-[14px] font-semibold text-midnight hover:bg-emerald-400"
          >
            <Dna size={17} />
            Start a Night Shift
            <ArrowRight size={15} />
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 rounded-xl border border-line bg-lab px-6 py-3 text-[14px] font-medium text-slate-200 hover:border-slate-500"
          >
            <Boxes size={16} />
            Explore the Evolution Engine
          </Link>
        </div>
        <div className="mt-6 font-mono text-[11.5px] tracking-[0.28em] text-slate-600">
          DISCOVER · MUTATE · COMPETE · VERIFY · LEARN · EVOLVE
        </div>

        {/* animated lineage */}
        <div className="mx-auto mt-12 max-w-4xl rounded-2xl border border-line bg-lab/50 p-6">
          <div className="mb-2 flex items-center justify-between text-[11px] text-slate-600">
            <span className="font-mono">evolutionary lineage — live genome of one night shift</span>
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-evolution animate-pulse-dot" />
              selection in progress
            </span>
          </div>
          <LineageAnimation />
          <div className="mt-2 flex flex-wrap justify-center gap-x-6 gap-y-1.5 text-[10.5px] text-slate-500">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-slate-500" /> baseline</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-verification" /> mutation</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-intelligence" /> crossover</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-evolution" /> verified</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-immune" /> rejected</span>
          </div>
        </div>
      </section>

      {/* product features */}
      <section id="product" className="mx-auto max-w-6xl px-6 py-16">
        <h2 className="text-center text-[26px] font-semibold text-slate-100">
          An engineering laboratory, not a chatbot
        </h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-[14px] leading-relaxed text-muted">
          Every decision EVOLVE makes leaves behind executable evidence: diffs, test results,
          counterexamples, benchmark samples and formal proofs.
        </p>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-xl border border-line bg-lab p-5 transition-colors hover:border-slate-600">
              <f.icon size={20} style={{ color: f.color }} strokeWidth={1.9} />
              <h3 className="mt-3 text-[15px] font-semibold text-slate-100">{f.title}</h3>
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* how it works */}
      <section id="how" className="border-y border-line bg-lab/30">
        <div className="mx-auto max-w-6xl px-6 py-16">
          <h2 className="text-center text-[26px] font-semibold text-slate-100">How it works</h2>
          <div className="mt-10 grid gap-3 md:grid-cols-4">
            {[
              ["01", "Connect", "Point EVOLVE at a public GitHub repository or the bundled authorised demo repo. It snapshots the code and profiles the baseline."],
              ["02", "Configure", "Choose duration, population size, budgets and objectives — quick test runs or a six-hour unattended overnight shift."],
              ["03", "Evolve", "Thirteen logical agents mutate, cross over, attack, verify, benchmark and select — with durable checkpoints and live streaming."],
              ["04", "Review", "Wake up to a morning intelligence report, an interactive evolution time machine and an authorised draft pull request."],
            ].map(([num, title, body]) => (
              <div key={num} className="rounded-xl border border-line bg-lab p-5">
                <div className="font-mono text-[22px] font-bold text-evolution/80">{num}</div>
                <h3 className="mt-2 text-[15px] font-semibold text-slate-100">{title}</h3>
                <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* technology / integrations */}
      <section id="tech" className="mx-auto max-w-6xl px-6 py-16">
        <h2 className="text-center text-[26px] font-semibold text-slate-100">Technology</h2>
        <div id="integrations" className="mt-10 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-line bg-lab p-6">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-200">
              <GitBranch size={16} className="text-evolution" /> Evolutionary core
            </div>
            <ul className="mt-4 space-y-2.5 text-[12.5px] leading-relaxed text-muted">
              <li>NSGA-II non-dominated sorting with crowding distance across time / memory / complexity</li>
              <li>Island-model populations: performance, memory, reliability, maintainability, scalability</li>
              <li>UCB1 multi-armed bandit allocating mutation strategies from verified rewards</li>
              <li>Four persistent memory categories in SQLite (WAL) with cross-run retrieval</li>
            </ul>
          </div>
          <div className="rounded-xl border border-line bg-lab p-6">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-200">
              <ShieldCheck size={16} className="text-verification" /> Verification stack
            </div>
            <ul className="mt-4 space-y-2.5 text-[12.5px] leading-relaxed text-muted">
              <li>Z3 symbolic execution over a documented int-domain subset</li>
              <li>Hypothesis property-based testing plus seeded fuzzing in a resource-limited sandbox</li>
              <li>Full repository regression suites; reference tests are protected from candidates</li>
              <li>SonarQube Cloud and Tirion adapters report their real availability — never faked</li>
            </ul>
          </div>
        </div>
        <div className="mt-8 rounded-xl border border-verification/25 bg-verification/5 p-5 text-center">
          <p className="text-[13px] leading-relaxed text-muted">
            <span className="font-semibold text-slate-200">Honesty policy:</span> no frontend-only
            simulation is presented as backend functionality, no mock integration as genuine, and
            no benchmark without measured evidence. If no improvement is found, EVOLVE says so.
          </p>
        </div>
      </section>

      {/* final CTA */}
      <section className="border-t border-line bg-lab/30">
        <div className="mx-auto max-w-6xl px-6 py-16 text-center">
          <h2 className="text-[28px] font-semibold text-slate-100">
            Code is no longer static.{" "}
            <span className="text-evolution">It evolves.</span>
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-[14px] text-muted">
            Run your first night shift on the authorised demo repository — genuine bottlenecks,
            genuine adversarial rejection, genuine benchmarks. No setup required.
          </p>
          <Link
            href="/connect"
            className="glow-emerald mt-8 inline-flex items-center gap-2 rounded-xl bg-evolution px-7 py-3.5 text-[15px] font-semibold text-midnight hover:bg-emerald-400"
          >
            <Dna size={18} />
            Start a Night Shift
            <ArrowRight size={16} />
          </Link>
        </div>
      </section>

      <footer className="border-t border-line py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 text-[11.5px] text-slate-600">
          <span>EVOLVE — Autonomous Software Evolution Engine</span>
          <span className="font-mono">Night Shift Hackathon 2026 submission</span>
        </div>
      </footer>
    </div>
  );
}
