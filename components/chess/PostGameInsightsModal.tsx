"use client";

import clsx from "clsx";
import { EvaluationChart } from "@/components/chess/EvaluationChart";
import { explainMoveInSimpleLanguage, formatBestMoveUci } from "@/lib/chess/analysis";
import { qualityPresentation } from "@/lib/chess/classification";
import { GameResult, MoveAnalysis, MoveQuality } from "@/lib/types";

type InsightsView = "summary" | "full";

interface PostGameInsightsModalProps {
  open: boolean;
  result: GameResult | null;
  analysis: MoveAnalysis[];
  analysisProgress: { done: number; total: number } | null;
  summary: Record<string, number>;
  view: InsightsView;
  onViewChange: (view: InsightsView) => void;
  onClose: () => void;
  onReplay: () => void;
  onNewGame: () => void;
  onOpenBoardReview: () => void;
}

// Ordre proche du recap chess.com, avec labels entierement en francais.
const QUALITY_ORDER: MoveQuality[] = ["brilliant", "great", "best", "excellent", "good", "book", "inaccuracy", "mistake", "miss", "blunder"];

function resultTitle(result: GameResult | null): string {
  if (result === "win") {
    return "Victoire";
  }
  if (result === "loss") {
    return "Defaite";
  }
  if (result === "draw") {
    return "Nulle";
  }
  return "Partie terminee";
}

export function PostGameInsightsModal({
  open,
  result,
  analysis,
  analysisProgress,
  summary,
  view,
  onViewChange,
  onClose,
  onReplay,
  onNewGame,
  onOpenBoardReview
}: PostGameInsightsModalProps) {
  if (!open) {
    return null;
  }

  return (
    <div className="insights-backdrop">
      <div className="insights-modal">
        <div className="insights-head">
          <div>
            <div className="insights-kicker">{resultTitle(result)}</div>
            <h2 className="insights-title">Analyse de la partie</h2>
          </div>
          <button className="ghost-btn rounded-xl px-3 py-2 text-sm" type="button" onClick={onClose}>
            Fermer
          </button>
        </div>

        <div className="insights-tabs">
          <button
            type="button"
            className={clsx("insights-tab", view === "summary" && "insights-tab-active")}
            onClick={() => onViewChange("summary")}
          >
            Resume
          </button>
          <button
            type="button"
            className={clsx("insights-tab", view === "full" && "insights-tab-active")}
            onClick={() => onViewChange("full")}
          >
            Analyse complete
          </button>
        </div>

        {view === "summary" && (
          <div className="insights-body">
            {analysisProgress && (
              <div className="insights-loading">Analyse en cours: {analysisProgress.done}/{analysisProgress.total}</div>
            )}

            <div className="insights-grid">
              {QUALITY_ORDER.map((qualityCode) => {
                const quality = qualityPresentation(qualityCode);
                return (
                  <div key={qualityCode} className="insight-stat">
                    <span className={clsx("insight-label", quality.colorClass)}>
                      <span className="insight-label-icon">{quality.icon}</span>
                      <span>{quality.label}</span>
                    </span>
                    <strong className={quality.colorClass}>{summary[quality.label] ?? 0}</strong>
                  </div>
                );
              })}
            </div>

            <div className="insights-actions">
              <button type="button" className="action-btn rounded-xl px-3 py-2 text-sm font-semibold text-white" onClick={onOpenBoardReview}>
                Voir la review
              </button>
              <button type="button" className="action-btn rounded-xl px-3 py-2 text-sm font-semibold text-white" onClick={() => onViewChange("full")}>
                Analyse complete
              </button>
              <button type="button" className="ghost-btn rounded-xl px-3 py-2 text-sm" onClick={onReplay}>
                Rejouer
              </button>
              <button type="button" className="ghost-btn rounded-xl px-3 py-2 text-sm" onClick={onNewGame}>
                Nouvelle partie
              </button>
            </div>
          </div>
        )}

        {view === "full" && (
          <div className="insights-body">
            <EvaluationChart analysis={analysis} />
            <div className="insights-actions">
              <button type="button" className="action-btn rounded-xl px-3 py-2 text-sm font-semibold text-white" onClick={onOpenBoardReview}>
                Ouvrir la review sur l'echiquier
              </button>
            </div>
            <div className="insights-timeline">
              {analysis.map((row) => {
                const quality = qualityPresentation(row.quality);
                return (
                  <details key={`detail-${row.ply}`} className="insight-row">
                    <summary>
                      <div className="insight-row-main">
                        <span className="insight-move">
                          {row.ply}. {row.moveSan}
                        </span>
                        <span className={clsx("insight-quality-chip", quality.colorClass)}>
                          <span className="insight-quality-icon">{quality.icon}</span>
                          <span>{quality.label}</span>
                        </span>
                      </div>
                    </summary>
                    <div className="insight-detail">
                      <div className="insight-best">Meilleur coup: {formatBestMoveUci(row.bestMoveUci)}</div>
                      <div className="insight-explain">{explainMoveInSimpleLanguage(row)}</div>
                    </div>
                  </details>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
