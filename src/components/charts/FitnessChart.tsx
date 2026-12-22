"use client";
// Fitness line chart (Recharts) — best verified median time per generation.
"use client";
import {
  CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from "recharts";

export default function FitnessChart({
  data,
  baselineMs,
}: {
  data: { gen: string; best_ms: number }[];
  baselineMs: number | null;
}) {
  return (
    <div className="h-[240px]">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="#1e2d42" strokeDasharray="3 6" />
          <XAxis dataKey="gen" tick={{ fill: "#94a3b8", fontSize: 11 }} stroke="#1e2d42" />
          <YAxis
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            stroke="#1e2d42"
            width={62}
            tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}s` : v >= 10 ? `${v.toFixed(0)}ms` : `${v.toFixed(2)}ms`)}
          />
          <Tooltip
            contentStyle={{ background: "#111c2a", border: "1px solid #1e2d42", borderRadius: 8, fontSize: 12 }}
            labelStyle={{ color: "#e2e8f0" }}
            formatter={(v) => [`${Number(v).toFixed(2)} ms`, "best verified"]}
          />
          {baselineMs != null && (
            <ReferenceLine
              y={baselineMs}
              stroke="#64748b"
              strokeDasharray="6 4"
              label={{ value: "baseline", fill: "#94a3b8", fontSize: 10, position: "insideTopRight" }}
            />
          )}
          <Line type="monotone" dataKey="best_ms" stroke="#10b981" strokeWidth={2.2} dot={{ r: 3.5, fill: "#10b981" }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
