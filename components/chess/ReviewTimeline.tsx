"use client";

import clsx from "clsx";
import { explainMoveInSimpleLanguage } from "@/lib/chess/analysis";
import { qualityPresentation } from "@/lib/chess/classification";
import { MoveAnalysis } from "@/lib/types";

interface ReviewTimelineProps {
  analysis: MoveAnalysis[];
  selectedPly: number;
  onSelectPly: (ply: number) => void;
}

export function ReviewTimeline({ analysis, selectedPly, onSelectPly }: ReviewTimelineProps) {
  if (!analysis.length) {
    return <div className="timeline-empty">L&apos;analyse sera disponible a la fin de la partie.</div>;
  }

  return (
    <div className="timeline-list">
      {analysis.map((row) => {
        const isActive = row.ply === selectedPly;
        const quality = qualityPresentation(row.quality);

        return (
          <article key={`review-${row.ply}`} className={clsx("timeline-item", isActive && "timeline-item-active")}>
            <button type="button" className="timeline-main" onClick={() => onSelectPly(row.ply)}>
              <span className="timeline-move">
                {row.ply}. {row.moveSan}
              </span>
              <span className={clsx("timeline-quality-chip", quality.colorClass)}>
                <span className="timeline-quality-icon">{quality.icon}</span>
                <span>{quality.label}</span>
              </span>
            </button>
            {isActive && (
              <div className="timeline-detail">
                <div>Evaluation: {Math.round(row.evalWhite)} cp</div>
                <div className="timeline-best">Meilleur coup: {row.bestMoveUci || "n/a"}</div>
                <button type="button" className="ghost-btn rounded-lg px-2 py-1 text-xs" onClick={() => onSelectPly(row.ply)}>
                  Voir le meilleur coup
                </button>
                <div className="timeline-explain">{explainMoveInSimpleLanguage(row)}</div>
                <div className="timeline-pv">Variante: {row.pv.slice(0, 6).join(" ") || "n/a"}</div>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
