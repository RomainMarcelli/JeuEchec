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
  playerElo?: number;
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

function eloToleranceFactor(playerElo?: number): number {
  // Notation adaptive: seuils un peu plus larges pour debutant, plus stricts a haut niveau.
  const elo = Number.isFinite(playerElo) ? Math.max(600, Math.min(2800, Math.round(playerElo as number))) : 1400;
  const ratio = (elo - 600) / 2200;
  return 1.22 - ratio * 0.37;
}

export function classifyMove(input: ClassificationInput): MoveQuality {
  if (isBrilliantMove(input)) {
    return "brilliant";
  }

  if (input.isBestMove) {
    return "best";
  }

  const factor = eloToleranceFactor(input.playerElo);
  const greatThreshold = Math.round(12 * factor);
  const excellentThreshold = Math.round(32 * factor);
  const goodThreshold = Math.round(85 * factor);
  const inaccuracyThreshold = Math.round(165 * factor);
  const mistakeThreshold = Math.round(320 * factor);
  const blunderThreshold = Math.round(560 * factor);

  if (input.delta <= greatThreshold) {
    return "great";
  }
  if (input.delta <= excellentThreshold) {
    return "excellent";
  }
  if (input.delta <= goodThreshold) {
    return "good";
  }
  if (input.delta <= inaccuracyThreshold) {
    return "inaccuracy";
  }
  if (input.delta <= mistakeThreshold) {
    return "mistake";
  }
  if (input.delta <= blunderThreshold) {
    return "blunder";
  }
  return "miss";
}

export function qualityOrder(quality: MoveQuality): number {
  switch (quality) {
    case "brilliant":
      return 9;
    case "great":
      return 8;
    case "best":
      return 7;
    case "excellent":
      return 6;
    case "good":
      return 5;
    case "book":
      return 4;
    case "inaccuracy":
      return 3;
    case "mistake":
      return 2;
    case "blunder":
      return 1;
    case "miss":
      return 0;
    default:
      return 0;
  }
}

export function isSevereMistake(quality: MoveQuality): boolean {
  return quality === "mistake" || quality === "blunder" || quality === "miss";
}

export function qualityLabel(quality: MoveQuality): string {
  switch (quality) {
    case "great":
      return "Tres bon coup";
    case "best":
      return "Meilleur coup";
    case "excellent":
      return "Excellent";
    case "good":
      return "Bon";
    case "book":
      return "Theorie";
    case "inaccuracy":
      return "Imprecision";
    case "mistake":
      return "Erreur";
    case "blunder":
      return "Gaffe";
    case "brilliant":
      return "Brillant";
    case "miss":
      return "Rate";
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
    case "great":
      return { label: "Tres bon coup", icon: "!", colorClass: "quality-great" };
    case "best":
      return { label: "Meilleur coup", icon: "\u2605", colorClass: "quality-best" };
    case "excellent":
      return { label: "Excellent", icon: "\ud83d\udc4d", colorClass: "quality-excellent" };
    case "good":
      return { label: "Bon", icon: "\u2713", colorClass: "quality-good" };
    case "book":
      return { label: "Theorie", icon: "\ud83d\udcd6", colorClass: "quality-book" };
    case "inaccuracy":
      return { label: "Imprecision", icon: "?!", colorClass: "quality-inaccuracy" };
    case "mistake":
      return { label: "Erreur", icon: "?", colorClass: "quality-mistake" };
    case "blunder":
      return { label: "Gaffe", icon: "??", colorClass: "quality-blunder" };
    case "miss":
      return { label: "Rate", icon: "\u2715", colorClass: "quality-miss" };
    default:
      return { label: quality, icon: "\u2022", colorClass: "" };
  }
}

export function tacticalThemeLabel(theme: string): string {
  switch (theme) {
    case "fork":
      return "Fourchette";
    case "pin":
      return "Clouage";
    case "skewer":
      return "Enfilade";
    case "hanging_piece":
      return "Piece pendue";
    case "exposed_king":
      return "Roi expose";
    case "overload":
      return "Surcharge";
    default:
      return theme;
  }
}

export function tacticalThemeIcon(theme: string): string {
  switch (theme) {
    case "fork":
      return "\u2694";
    case "pin":
      return "\ud83d\udccc";
    case "skewer":
      return "\ud83c\udfaf";
    case "hanging_piece":
      return "\ud83e\udea4";
    case "exposed_king":
      return "\ud83d\udc51";
    case "overload":
      return "\ud83e\udde0";
    default:
      return "\u2022";
  }
}
