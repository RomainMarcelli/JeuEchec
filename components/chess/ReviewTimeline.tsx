"use client";

import { useEffect, useRef } from "react";
import clsx from "clsx";
import { explainMoveInSimpleLanguage, formatBestMoveUci } from "@/lib/chess/analysis";
import { qualityPresentation, tacticalThemeIcon, tacticalThemeLabel } from "@/lib/chess/classification";
import { isPlayerMoveInReview } from "@/lib/chess/review";
import { MoveAnalysis } from "@/lib/types";

interface ReviewTimelineProps {
  analysis: MoveAnalysis[];
  selectedPly: number;
  onSelectPly: (ply: number) => void;
  onShowBestMove?: (ply: number) => void;
  analysisPlayerSide?: "w" | "b";
  playerOnlyInsights?: boolean;
}

export function ReviewTimeline({
  analysis,
  selectedPly,
  onSelectPly,
  onShowBestMove,
  analysisPlayerSide,
  playerOnlyInsights = false
}: ReviewTimelineProps) {
  const rowRefs = useRef<Record<number, HTMLElement | null>>({});

  useEffect(() => {
    const activeRow = rowRefs.current[selectedPly];
    if (!activeRow) {
      return;
    }
    activeRow.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedPly, analysis.length]);

  if (!analysis.length) {
    return <div className="timeline-empty">L&apos;analyse sera disponible a la fin de la partie.</div>;
  }

  return (
    <div className="timeline-list">
      {analysis.map((row) => {
        const isActive = row.ply === selectedPly;
        const quality = qualityPresentation(row.quality);
        const isPlayerMove = isPlayerMoveInReview(row, analysisPlayerSide, playerOnlyInsights);

        return (
          <article
            key={`review-${row.ply}`}
            ref={(node) => {
              rowRefs.current[row.ply] = node;
            }}
            className={clsx("timeline-item", isActive && "timeline-item-active")}
          >
            <button type="button" className="timeline-main" onClick={() => onSelectPly(row.ply)}>
              <span className="timeline-move">
                {row.ply}. {row.moveSan}
              </span>
              {isPlayerMove ? (
                <span className={clsx("timeline-quality-chip", quality.colorClass)}>
                  <span className="timeline-quality-icon">{quality.icon}</span>
                  <span>{quality.label}</span>
                </span>
              ) : (
                <span className="timeline-quality-chip timeline-quality-chip-neutral">
                  <span className="timeline-quality-icon">.</span>
                  <span>Coup adverse</span>
                </span>
              )}
            </button>
            {isActive && (
              <div className="timeline-detail">
                {isPlayerMove ? (
                  <>
                    <div className="timeline-best">Meilleur coup: {formatBestMoveUci(row.bestMoveUci)}</div>
                    <button
                      type="button"
                      className="ghost-btn rounded-lg px-2 py-1 text-xs"
                      onClick={() => (onShowBestMove ? onShowBestMove(row.ply) : onSelectPly(row.ply))}
                    >
                      Voir le meilleur coup
                    </button>
                    <div className="timeline-explain">{explainMoveInSimpleLanguage(row)}</div>
                    {Boolean(row.themes?.length) && (
                      <div className="timeline-themes">
                        {row.themes?.map((theme) => (
                          <span key={`${row.ply}-${theme}`} className="timeline-theme-chip">
                            <span>{tacticalThemeIcon(theme)}</span>
                            <span>{tacticalThemeLabel(theme)}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="timeline-opponent-note">
                    Coup de l&apos;adversaire affiche pour contexte. L&apos;analyse detaillee reste focalisee sur tes decisions.
                  </div>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

