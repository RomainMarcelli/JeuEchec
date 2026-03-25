import { MoveAnalysis } from "@/lib/types";

export function isPlayerMoveInReview(
  row: MoveAnalysis,
  analysisPlayerSide: "w" | "b" | undefined,
  playerOnlyInsights: boolean
): boolean {
  if (!playerOnlyInsights || !analysisPlayerSide) {
    return true;
  }
  return row.side === analysisPlayerSide;
}

export function reviewBadgeLabel(
  row: MoveAnalysis,
  analysisPlayerSide: "w" | "b" | undefined,
  playerOnlyInsights: boolean
): string {
  return isPlayerMoveInReview(row, analysisPlayerSide, playerOnlyInsights) ? "player" : "opponent";
}

