import { Chess, Move } from "chess.js";
import { stockfishClient } from "@/lib/stockfish/client";
import { classifyMove, normalizeEval, qualityLabel } from "@/lib/chess/classification";
import { MoveAnalysis } from "@/lib/types";

// Configuration contract for post-game analysis.
interface AnalyzeGameParams {
  moves: Move[];
  depth?: number;
  movetime?: number;
  onProgress?: (done: number, total: number) => void;
}

function toUci(move: Move): string {
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}

function asWhitePerspective(value: number, side: "w" | "b"): number {
  return side === "w" ? value : -value;
}

function buildSuggestion(bestMoveUci: string, pv: string[]): string {
  if (!bestMoveUci) {
    return "Aucune suggestion disponible.";
  }
  const line = pv.slice(0, 5).join(" ");
  if (!line) {
    return `Considerer ${bestMoveUci} dans cette position.`;
  }
  return `Ligne recommandee: ${line}`;
}

export async function analyzeGame({ moves, depth = 14, movetime = 260, onProgress }: AnalyzeGameParams): Promise<MoveAnalysis[]> {
  const analysis: MoveAnalysis[] = [];
  const replay = new Chess();

  for (let i = 0; i < moves.length; i += 1) {
    const move = moves[i];
    const side = replay.turn();
    const fenBefore = replay.fen();

    const best = await stockfishClient.analyzePosition({
      fen: fenBefore,
      depth,
      movetime,
      multipv: 1,
      skillLevel: 20
    });

    replay.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion
    });

    const fenAfter = replay.fen();
    const playedEvalRaw = await stockfishClient.analyzePosition({
      fen: fenAfter,
      depth: Math.max(10, depth - 2),
      movetime: Math.max(160, movetime - 60),
      multipv: 1,
      skillLevel: 20
    });

    const bestEval = normalizeEval(best.scoreCp, best.mate);
    const playedEval = -normalizeEval(playedEvalRaw.scoreCp, playedEvalRaw.mate);
    const delta = Math.max(0, bestEval - playedEval);
    const moveUci = toUci(move);
    const quality = classifyMove({
      delta,
      isBestMove: moveUci === best.bestMove,
      bestEval,
      playedEval,
      side,
      fenBefore,
      fenAfter
    });

    analysis.push({
      ply: i + 1,
      side,
      moveSan: move.san,
      moveUci,
      bestMoveUci: best.bestMove,
      quality,
      bestEval,
      playedEval,
      evalWhite: asWhitePerspective(playedEval, side),
      delta,
      pv: best.pv,
      suggestion: buildSuggestion(best.bestMove, best.pv),
      fenBefore,
      fenAfter
    });

    onProgress?.(i + 1, moves.length);
  }

  return analysis;
}

export function summarizeAnalysis(analysis: MoveAnalysis[]): Record<string, number> {
  return analysis.reduce<Record<string, number>>((acc, move) => {
    const key = qualityLabel(move.quality);
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
}
