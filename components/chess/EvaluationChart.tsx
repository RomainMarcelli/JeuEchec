"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { MoveAnalysis } from "@/lib/types";

// Compact chart used in the analysis side panel.
interface EvaluationChartProps {
  analysis: MoveAnalysis[];
}

export function EvaluationChart({ analysis }: EvaluationChartProps) {
  const data = analysis.map((entry) => ({
    ply: entry.ply,
    eval: Math.max(-1200, Math.min(1200, entry.evalWhite)),
    move: entry.moveSan
  }));

  if (!data.length) {
    return (
      <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-[color:var(--border)] text-sm text-[color:var(--text-soft)]">
        Le graphe apparait apres l&apos;analyse.
      </div>
    );
  }

  return (
    <div className="h-44 w-full rounded-xl border border-[color:var(--border)] bg-black/5 p-2">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.35)" />
          <XAxis dataKey="ply" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} domain={[-1200, 1200]} />
          <Tooltip
            contentStyle={{
              backgroundColor: "rgba(15, 23, 42, 0.9)",
              borderColor: "rgba(148, 163, 184, 0.4)",
              borderRadius: "8px",
              color: "#e2e8f0"
            }}
            formatter={(value: number) => [`${Math.round(value)} cp`, "Evaluation"]}
            labelFormatter={(value: number) => `Coup ${value}`}
          />
          <Line type="monotone" dataKey="eval" stroke="#22c55e" strokeWidth={2} dot={false} isAnimationActive />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
