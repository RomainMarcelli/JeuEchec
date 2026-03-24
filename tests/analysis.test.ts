import { Chess } from "chess.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { analysisStockfishClient } from "@/lib/stockfish/client";
import { analyzeGame, explainMoveInSimpleLanguage, summarizeAnalysis } from "@/lib/chess/analysis";
import { MoveAnalysis } from "@/lib/types";

vi.mock("@/lib/stockfish/client", () => ({
  analysisStockfishClient: {
    analyzePosition: vi.fn()
  },
  stockfishClient: {
    analyzePosition: vi.fn()
  }
}));

describe("lib/chess/analysis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resume les qualites de coups", () => {
    const rows: MoveAnalysis[] = [
      { ply: 1, side: "w", moveSan: "e4", moveUci: "e2e4", bestMoveUci: "e2e4", quality: "best", bestEval: 20, playedEval: 20, evalWhite: 20, delta: 0, pv: [], suggestion: "", fenBefore: "", fenAfter: "" },
      { ply: 2, side: "b", moveSan: "e5", moveUci: "e7e5", bestMoveUci: "e7e5", quality: "good", bestEval: 10, playedEval: 0, evalWhite: 0, delta: 10, pv: [], suggestion: "", fenBefore: "", fenAfter: "" },
      { ply: 3, side: "w", moveSan: "Nf3", moveUci: "g1f3", bestMoveUci: "g1f3", quality: "good", bestEval: 20, playedEval: 5, evalWhite: 5, delta: 15, pv: [], suggestion: "", fenBefore: "", fenAfter: "" }
    ];

    expect(summarizeAnalysis(rows)).toEqual({
      "Meilleur coup": 1,
      Bon: 2
    });
  });

  it("fournit une explication en langage naturel", () => {
    const row: MoveAnalysis = {
      ply: 1,
      side: "w",
      moveSan: "Qh5",
      moveUci: "d1h5",
      bestMoveUci: "d1h5",
      quality: "blunder",
      bestEval: 200,
      playedEval: -220,
      evalWhite: -220,
      delta: 420,
      pv: ["d1h5", "g7g6"],
      suggestion: "",
      fenBefore: "",
      fenAfter: ""
    };

    expect(explainMoveInSimpleLanguage(row)).toMatch(/gaffe/i);
  });

  it("analyse les coups en comparant best move et coup joue", async () => {
    const analyzeMock = vi.mocked(analysisStockfishClient.analyzePosition);
    analyzeMock
      .mockResolvedValueOnce({ bestMove: "e2e4", scoreCp: 20, mate: null, pv: ["e2e4", "e7e5"] })
      .mockResolvedValueOnce({ bestMove: "", scoreCp: -15, mate: null, pv: [] })
      .mockResolvedValueOnce({ bestMove: "e7e5", scoreCp: 10, mate: null, pv: ["e7e5", "g1f3"] })
      .mockResolvedValueOnce({ bestMove: "", scoreCp: -8, mate: null, pv: [] });

    const game = new Chess();
    game.move("e4");
    game.move("e5");

    const rows = await analyzeGame({
      moves: game.history({ verbose: true }),
      depth: 8,
      movetime: 100
    });

    expect(rows).toHaveLength(2);
    expect(rows[0].moveUci).toBe("e2e4");
    expect(rows[0].bestMoveUci).toBe("e2e4");
    expect(rows[1].moveUci).toBe("e7e5");
    expect(analyzeMock).toHaveBeenCalledTimes(4);
  });
});
