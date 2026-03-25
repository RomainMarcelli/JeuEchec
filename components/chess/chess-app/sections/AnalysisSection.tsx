"use client";

import { EvaluationChart } from "@/components/chess/EvaluationChart";
import { ReviewTimeline } from "@/components/chess/ReviewTimeline";
import { AnalysisScope, MoveAnalysis } from "@/lib/types";

interface AnalysisSectionProps {
  analysisProgress: { done: number; total: number } | null;
  analysisStage: "idle" | "quick" | "deep";
  analysisScope: AnalysisScope;
  onToggleAnalysisScope: () => void;
  scopedAnalysis: MoveAnalysis[];
  selectedTimelinePly: number;
  onSelectTimelinePly: (ply: number) => void;
  onShowBestMove: (ply: number) => void;
  onReviewPrevious: () => void;
  onReviewNext: () => void;
  onReplay: () => void;
  isReviewMode: boolean;
  onCloseReview: () => void;
  displaySanMoves: string[];
  actionableReport: { strengths: string[]; priorities: string[]; nextExercise: string } | null;
}

export function AnalysisSection({
  analysisProgress,
  analysisStage,
  analysisScope,
  onToggleAnalysisScope,
  scopedAnalysis,
  selectedTimelinePly,
  onSelectTimelinePly,
  onShowBestMove,
  onReviewPrevious,
  onReviewNext,
  onReplay,
  isReviewMode,
  onCloseReview,
  displaySanMoves,
  actionableReport
}: AnalysisSectionProps) {
  return (
    <>
      <div className="history-card">
        <div className="history-head">
          <h4>Analyse</h4>
          <div className="footer-actions">
            {analysisProgress && (
              <span className="right-progress">
                Analyse ({analysisStage === "deep" ? "approfondie" : "rapide"}): {analysisProgress.done}/{analysisProgress.total}
              </span>
            )}
            <button type="button" className="ghost-btn rounded-xl px-3 py-2 text-sm" onClick={onToggleAnalysisScope}>
              {analysisScope === "player" ? "Voir tous les coups" : "Voir mes coups"}
            </button>
          </div>
        </div>
        <EvaluationChart analysis={scopedAnalysis} />
        <ReviewTimeline
          analysis={scopedAnalysis}
          selectedPly={selectedTimelinePly}
          onSelectPly={onSelectTimelinePly}
          onShowBestMove={onShowBestMove}
        />
      </div>

      <div className="history-card">
        <div className="history-head">
          <h4>Navigation review</h4>
        </div>
        <div className="footer-actions review-nav-actions">
          <button type="button" onClick={onReviewPrevious} className="ghost-btn rounded-xl px-3 py-2 text-sm review-nav-btn">
            Coup precedent
          </button>
          <button type="button" onClick={onReviewNext} className="ghost-btn rounded-xl px-3 py-2 text-sm review-nav-btn">
            Coup suivant
          </button>
          <button type="button" onClick={onReplay} className="ghost-btn rounded-xl px-3 py-2 text-sm review-nav-btn">
            Rejouer
          </button>
          {isReviewMode && (
            <button type="button" onClick={onCloseReview} className="ghost-btn rounded-xl px-3 py-2 text-sm review-nav-btn">
              Quitter review
            </button>
          )}
        </div>
      </div>

      <div className="move-table">
        <h4>Coups</h4>
        <div className="move-grid">
          {Array.from({ length: Math.ceil(displaySanMoves.length / 2) }).map((_, index) => {
            const whiteMove = displaySanMoves[index * 2];
            const blackMove = displaySanMoves[index * 2 + 1];
            return (
              <div key={`move-row-${index}`} className="move-row">
                <span className="move-num">{index + 1}.</span>
                <span>{whiteMove ?? "-"}</span>
                <span>{blackMove ?? "-"}</span>
              </div>
            );
          })}
        </div>
      </div>

      {actionableReport && (
        <div className="history-card">
          <div className="history-head">
            <h4>Rapport coach (30s)</h4>
          </div>
          <div className="settings-grid">
            <div className="settings-row">
              <strong>Forces:</strong> {actionableReport.strengths[0]}
            </div>
            <div className="settings-row">
              <strong>Priorite 1:</strong> {actionableReport.priorities[0]}
            </div>
            <div className="settings-row">
              <strong>Exercice:</strong> {actionableReport.nextExercise}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

