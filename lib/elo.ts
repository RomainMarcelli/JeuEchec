import { GameResult } from "@/lib/types";

// Fixed progression model requested by the spec.
const ELO_STEP = {
  win: 3,
  loss: -3,
  draw: 1
} as const;

export function computeEloDelta(result: GameResult): number {
  return ELO_STEP[result];
}

export function applyEloResult(current: number, result: GameResult): number {
  return Math.max(600, current + computeEloDelta(result));
}
