"use client";
// Minimal, consistent dark-lab UI kit shared by all pages.
import { ReactNode } from "react";

export function Card({
  children,
  className = "",
  padded = true,
}: {
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border border-line bg-lab ${padded ? "p-5" : ""} ${className}`}
    >
      {children}
    </div>
  );
}

export function CardTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h3 className="text-[13px] font-semibold uppercase tracking-[0.14em] text-slate-300">
        {children}
      </h3>
      {right}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-100">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-3xl text-[13px] leading-relaxed text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  accent = "text-slate-100",
  pulse = false,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  accent?: string;
  pulse?: boolean;
}) {
  return (
    <div className="rounded-xl border border-line bg-lab px-4 py-3.5">
      <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
        {pulse && <span className="h-1.5 w-1.5 rounded-full bg-evolution animate-pulse-dot" />}
        {label}
      </div>
      <div className={`mt-1.5 font-mono text-[22px] font-semibold leading-none ${accent}`}>
        {value}
      </div>
      {sub && <div className="mt-1.5 text-[11px] text-muted">{sub}</div>}
    </div>
  );
}

const badgeStyles: Record<string, string> = {
  green: "bg-evolution/10 text-evolution border-evolution/30",
  purple: "bg-intelligence/10 text-intelligence border-intelligence/30",
  blue: "bg-verification/10 text-verification border-verification/30",
  red: "bg-immune/10 text-immune border-immune/30",
  amber: "bg-amber-500/10 text-amber-400 border-amber-500/30",
  slate: "bg-slate-500/10 text-slate-400 border-slate-500/30",
};

export function Badge({
  children,
  color = "slate",
  className = "",
}: {
  children: ReactNode;
  color?: keyof typeof badgeStyles;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${badgeStyles[color]} ${className}`}
    >
      {children}
    </span>
  );
}

export function statusBadgeColor(status: string): keyof typeof badgeStyles {
  switch (status) {
    case "verified":
    case "completed":
    case "running":
    case "ok":
    case "pass":
    case "unsat":
    case "improvement_verified":
      return "green";
    case "rejected":
    case "failed":
    case "fail":
    case "sat":
      return "red";
    case "pending":
    case "testing":
    case "paused":
    case "recovering":
    case "created":
      return "purple";
    case "unknown":
    case "degraded":
    case "incomplete":
      return "amber";
    default:
      return "slate";
  }
}

export function Button({
  children,
  onClick,
  variant = "default",
  disabled = false,
  className = "",
  type = "button",
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "default" | "danger" | "ghost";
  disabled?: boolean;
  className?: string;
  type?: "button" | "submit";
  title?: string;
}) {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45";
  const styles = {
    primary: "bg-evolution text-midnight hover:bg-emerald-400 font-semibold",
    default: "border border-line bg-lab-2 text-slate-200 hover:border-slate-500 hover:bg-[#1a2941]",
    danger: "border border-immune/40 bg-immune/10 text-immune hover:bg-immune/20",
    ghost: "text-muted hover:text-slate-200",
  }[variant];
  return (
    <button type={type} onClick={onClick} disabled={disabled} title={title} className={`${base} ${styles} ${className}`}>
      {children}
    </button>
  );
}

export function Select({
  value,
  onChange,
  options,
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  className?: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`rounded-lg border border-line bg-lab-2 px-3 py-2 text-[13px] text-slate-200 outline-none focus:border-verification ${className}`}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value} className="bg-lab">
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Input({
  value,
  onChange,
  placeholder,
  type = "text",
  className = "",
  mono = false,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
  className?: string;
  mono?: boolean;
}) {
  return (
    <input
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={`w-full rounded-lg border border-line bg-lab-2 px-3.5 py-2.5 text-[13px] text-slate-200 placeholder:text-slate-600 outline-none focus:border-verification ${
        mono ? "font-mono" : ""
      } ${className}`}
    />
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-line bg-lab-2 px-3.5 py-3">
      <span>
        <span className="block text-[13px] text-slate-200">{label}</span>
        {hint && <span className="mt-0.5 block text-[11px] leading-snug text-muted">{hint}</span>}
      </span>
      <span
        onClick={(e) => {
          e.preventDefault();
          onChange(!checked);
        }}
        className={`mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
          checked ? "border-evolution/60 bg-evolution/30" : "border-line bg-slate-800"
        }`}
      >
        <span
          className={`mx-0.5 h-3.5 w-3.5 rounded-full transition-transform ${
            checked ? "translate-x-4 bg-evolution" : "bg-slate-500"
          }`}
        />
      </span>
    </label>
  );
}

export function Tabs({
  tabs,
  active,
  onChange,
}: {
  tabs: { key: string; label: string; count?: number }[];
  active: string;
  onChange: (k: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {tabs.map((t) => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          className={`rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
            active === t.key
              ? "bg-evolution/15 text-evolution border border-evolution/40"
              : "border border-line text-muted hover:text-slate-200 hover:border-slate-600"
          }`}
        >
          {t.label}
          {t.count != null && <span className="ml-1.5 font-mono text-[11px] opacity-75">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line px-6 py-14 text-center">
      <div className="mb-3 font-mono text-[13px] text-slate-600">{`{ … }`}</div>
      <div className="text-[14px] font-medium text-slate-300">{title}</div>
      {hint && <div className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-muted">{hint}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-immune/40 bg-immune/5 px-5 py-4 text-[13px] text-immune">
      {message}
    </div>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="space-y-2.5">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="h-3.5 animate-pulse rounded bg-slate-800/70" style={{ width: `${90 - i * 14}%` }} />
      ))}
    </div>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full min-w-[560px] text-left text-[12.5px]">
        <thead>
          <tr className="border-b border-line bg-lab-2">
            {head.map((h) => (
              <th key={h} className="px-3.5 py-2.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line/60">{children}</tbody>
      </table>
    </div>
  );
}

export function Mono({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`font-mono text-[12px] ${className}`}>{children}</span>;
}

export function DiffView({ diff, maxHeight = 380 }: { diff: string; maxHeight?: number }) {
  if (!diff) return <div className="text-[12.5px] text-muted">No diff available.</div>;
  return (
    <pre
      className="overflow-auto rounded-lg border border-line bg-[#0a1220] p-3 font-mono text-[11.5px] leading-[1.55]"
      style={{ maxHeight }}
    >
      {diff.split("\n").map((line, i) => {
        let cls = "text-slate-400";
        if (line.startsWith("+")) cls = "text-evolution bg-evolution/5";
        else if (line.startsWith("-")) cls = "text-immune bg-immune/5";
        else if (line.startsWith("@@") || line.startsWith("+++") || line.startsWith("---"))
          cls = "text-verification";
        return (
          <div key={i} className={`px-1 ${cls}`}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}
