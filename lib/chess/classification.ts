import { Chess } from "chess.js";
import { MoveQuality } from "@/lib/types";

// Simplified material model for brilliant-move heuristic.
const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0
};

function getMaterialForSide(chess: Chess, side: "w" | "b"): number {
  return chess
    .board()
    .flat()
    .filter((piece) => piece && piece.color === side)
    .reduce((sum, piece) => sum + PIECE_VALUES[piece!.type], 0);
}

export function normalizeEval(scoreCp: number, mate: number | null): number {
  if (mate === null) {
    return scoreCp;
  }
  const sign = mate > 0 ? 1 : -1;
  return sign * (10000 - Math.min(Math.abs(mate), 50) * 100);
}

interface ClassificationInput {
  delta: number;
  isBestMove: boolean;
  bestEval: number;
  playedEval: number;
  side: "w" | "b";
  fenBefore: string;
  fenAfter: string;
}

function isBrilliantMove(input: ClassificationInput): boolean {
  if (input.delta > 40 || input.bestEval < -150) {
    return false;
  }

  const before = new Chess(input.fenBefore);
  const after = new Chess(input.fenAfter);
  const materialBefore = getMaterialForSide(before, input.side);
  const materialAfter = getMaterialForSide(after, input.side);
  const lostMaterial = materialBefore - materialAfter;

  return lostMaterial >= 3 && input.playedEval >= input.bestEval - 30;
}

export function classifyMove(input: ClassificationInput): MoveQuality {
  if (isBrilliantMove(input)) {
    return "brilliant";
  }

  if (input.isBestMove) {
    return "best";
  }

  if (input.delta <= 20) {
    return "excellent";
  }
  if (input.delta <= 75) {
    return "good";
  }
  if (input.delta <= 150) {
    return "inaccuracy";
  }
  if (input.delta <= 300) {
    return "mistake";
  }
  return "blunder";
}

export function qualityLabel(quality: MoveQuality): string {
  switch (quality) {
    case "best":
      return "Meilleur coup";
    case "excellent":
      return "Excellent";
    case "good":
      return "Bon";
    case "inaccuracy":
      return "Imprecision";
    case "mistake":
      return "Erreur";
    case "blunder":
      return "Gaffe";
    case "brilliant":
      return "Brillant";
    default:
      return quality;
  }
}

export interface QualityPresentation {
  label: string;
  icon: string;
  colorClass: string;
}

export function qualityPresentation(quality: MoveQuality): QualityPresentation {
  switch (quality) {
    case "brilliant":
      return { label: "Brillant", icon: "!!", colorClass: "quality-brilliant" };
    case "best":
      return { label: "Meilleur coup", icon: "\u2605", colorClass: "quality-best" };
    case "excellent":
      return { label: "Excellent", icon: "+", colorClass: "quality-excellent" };
    case "good":
      return { label: "Bon", icon: "\u2713", colorClass: "quality-good" };
    case "inaccuracy":
      return { label: "Imprecision", icon: "?!", colorClass: "quality-inaccuracy" };
    case "mistake":
      return { label: "Erreur", icon: "?", colorClass: "quality-mistake" };
    case "blunder":
      return { label: "Gaffe", icon: "??", colorClass: "quality-blunder" };
    default:
      return { label: quality, icon: "\u2022", colorClass: "" };
  }
}
