"use client";

import clsx from "clsx";
import { CSSProperties, MouseEvent, RefObject } from "react";
import { AdvantageBar } from "@/components/chess/AdvantageBar";
import { CapturedPieces } from "@/components/chess/CapturedPieces";
import { ReviewTimeline } from "@/components/chess/ReviewTimeline";
import { BestMoveCoachState, ClockState, PremoveChoice } from "@/components/chess/chess-app/helpers";
import { MoveAnalysis, TimeControl } from "@/lib/types";

interface PlaySectionProps {
  timeControl: TimeControl;
  clockState: ClockState;
  formatClock: (ms: number) => string;
  formatTimeControlBadge: (timeControl: TimeControl) => string;
  networkClassName: string;
  networkLabel: string;
  networkLatencyMs: number | null;
  networkJitterMs: number | null;
  coachMode: boolean;
  premove: PremoveChoice | null;
  capturedByBlack: string[];
  blackAdvantage: number;
  capturedByWhite: string[];
  whiteAdvantage: number;
  boardStageRef: RefObject<HTMLDivElement | null>;
  boardSize: number;
  onToggleFocusByDoubleClick: (event: MouseEvent<HTMLDivElement>) => void;
  ChessboardComponent: React.ComponentType<Record<string, unknown>>;
  displayFen: string;
  onPieceDrop: (sourceSquare: string, targetSquare: string, piece: string) => boolean;
  onSquareClick?: (square: string) => void;
  boardOrientation: "white" | "black";
  customSquareStyles: Record<string, CSSProperties>;
  arePiecesDraggable: boolean;
  displayEvalCp: number;
  showReview: boolean;
  onReviewPrevious: () => void;
  onReviewNext: () => void;
  reviewAnalysis: MoveAnalysis[];
  reviewPlayerSide: "w" | "b";
  selectedTimelinePly: number;
  onSelectTimelinePly: (ply: number) => void;
  onShowBestMove: (ply: number) => void;
  bestMoveCoach: BestMoveCoachState | null;
  onCloseBestMoveCoach: () => void;
}

export function PlaySection({
  timeControl,
  clockState,
  formatClock,
  formatTimeControlBadge,
  networkClassName,
  networkLabel,
  networkLatencyMs,
  networkJitterMs,
  coachMode,
  premove,
  capturedByBlack,
  blackAdvantage,
  capturedByWhite,
  whiteAdvantage,
  boardStageRef,
  boardSize,
  onToggleFocusByDoubleClick,
  ChessboardComponent,
  displayFen,
  onPieceDrop,
  onSquareClick,
  boardOrientation,
  customSquareStyles,
  arePiecesDraggable,
  displayEvalCp,
  showReview,
  onReviewPrevious,
  onReviewNext,
  reviewAnalysis,
  reviewPlayerSide,
  selectedTimelinePly,
  onSelectTimelinePly,
  onShowBestMove,
  bestMoveCoach,
  onCloseBestMoveCoach
}: PlaySectionProps) {
  const Chessboard = ChessboardComponent;

  return (
    <div className={clsx("play-layout", showReview && "play-layout-review")}>
      <div className="board-zone board-zone-play">
        {timeControl.preset !== "unlimited" ? (
          <div className="clock-strip">
            <div className={clsx("clock-pill", clockState.active === "w" && "clock-pill-active")}>Blancs {formatClock(clockState.whiteMs)}</div>
            <div className={clsx("clock-pill", clockState.active === "b" && "clock-pill-active")}>Noirs {formatClock(clockState.blackMs)}</div>
            <div className="clock-meta">{formatTimeControlBadge(timeControl)}</div>
            <div className={clsx("clock-meta", "network-chip", networkClassName)}>
              Reseau: {networkLabel}
              {networkLatencyMs !== null ? ` ${networkLatencyMs}ms` : ""}
              {networkJitterMs !== null ? ` | jitter ${networkJitterMs}ms` : ""}
            </div>
            {coachMode && <div className="clock-meta">Raccourci: U pour annuler en entrainement</div>}
            {premove && <div className="clock-meta clock-meta-premove">Premove: {premove.from}-{premove.to}</div>}
          </div>
        ) : (
          <div className="clock-strip">
            <div className="clock-meta">Temps illimite</div>
            <div className={clsx("clock-meta", "network-chip", networkClassName)}>
              Reseau: {networkLabel}
              {networkLatencyMs !== null ? ` ${networkLatencyMs}ms` : ""}
              {networkJitterMs !== null ? ` | jitter ${networkJitterMs}ms` : ""}
            </div>
            {coachMode && <div className="clock-meta">Raccourci: U pour annuler en entrainement</div>}
            {premove && <div className="clock-meta clock-meta-premove">Premove: {premove.from}-{premove.to}</div>}
          </div>
        )}
        <CapturedPieces title="Captures noires" pieces={capturedByBlack} score={blackAdvantage} capturedColor="w" />
        <div className="board-stage" ref={boardStageRef}>
          <div className="board-shell" data-testid="board-shell" style={{ width: boardSize, height: boardSize }} onDoubleClick={onToggleFocusByDoubleClick}>
            <Chessboard
              id="main-board"
              position={displayFen}
              boardWidth={boardSize}
              onPieceDrop={onPieceDrop}
              onSquareClick={onSquareClick}
              boardOrientation={boardOrientation}
              customSquareStyles={customSquareStyles}
              animationDuration={210}
              arePiecesDraggable={arePiecesDraggable}
            />
          </div>
          <AdvantageBar evalCp={displayEvalCp} />
        </div>
        {bestMoveCoach && (
          <aside className="coach-float-mini panel" role="status" aria-live="polite" aria-label="Explication du meilleur coup">
            <div className="coach-float-head">
              <h4>Meilleur coup</h4>
              <button type="button" className="ghost-btn rounded-lg px-2 py-1 text-xs" onClick={onCloseBestMoveCoach}>
                Fermer
              </button>
            </div>
            <p className="coach-float-best">
              #{bestMoveCoach.ply}: <strong>{bestMoveCoach.bestMove}</strong>
            </p>
            <p className="coach-float-reason">{bestMoveCoach.reason}</p>
          </aside>
        )}
        <CapturedPieces title="Captures blanches" pieces={capturedByWhite} score={whiteAdvantage} capturedColor="b" />
      </div>

      {showReview && (
        <aside className="play-review panel">
          <div className="history-head">
            <h4>Review</h4>
            <div className="footer-actions review-nav-actions">
              <button type="button" onClick={onReviewPrevious} className="ghost-btn rounded-xl px-3 py-2 text-sm review-nav-btn">
                Precedent
              </button>
              <button type="button" onClick={onReviewNext} className="ghost-btn rounded-xl px-3 py-2 text-sm review-nav-btn">
                Suivant
              </button>
            </div>
          </div>

          <ReviewTimeline
            analysis={reviewAnalysis}
            selectedPly={selectedTimelinePly}
            onSelectPly={onSelectTimelinePly}
            onShowBestMove={onShowBestMove}
            analysisPlayerSide={reviewPlayerSide}
            playerOnlyInsights
          />
        </aside>
      )}
    </div>
  );
}
