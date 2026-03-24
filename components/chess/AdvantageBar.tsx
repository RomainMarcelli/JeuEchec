"use client";

interface AdvantageBarProps {
  evalCp: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function AdvantageBar({ evalCp }: AdvantageBarProps) {
  const normalized = clamp(evalCp / 100, -10, 10);
  const whitePercent = ((normalized + 10) / 20) * 100;
  const evalText = normalized >= 0 ? `+${normalized.toFixed(1)}` : normalized.toFixed(1);

  return (
    <div className="advantage-shell" aria-label="Barre d'avantage">
      <div className="advantage-track">
        <div className="advantage-white" style={{ height: `${whitePercent}%` }} />
        <div className="advantage-black" style={{ height: `${100 - whitePercent}%` }} />
      </div>
      <div className="advantage-label">{evalText}</div>
    </div>
  );
}
