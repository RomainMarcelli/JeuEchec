import { describe, expect, it } from "vitest";
import { buildPuzzlesFromHistory, buildTrainingPlan, updatePuzzleReviewSchedule } from "@/lib/chess/training";
import { StoredGame } from "@/lib/types";

const sampleHistory: StoredGame[] = [
  {
    id: 1,
    createdAt: new Date().toISOString(),
    result: "loss",
    botElo: 600,
    playerColor: "white",
    opening: "Italienne",
    pgn: "1.e4 e5",
    moves: ["e2e4", "e7e5"],
    analysis: [
      {
        ply: 1,
        side: "w",
        moveSan: "e4",
        moveUci: "e2e4",
        bestMoveUci: "e2e4",
        quality: "best",
        bestEval: 20,
        playedEval: 20,
        evalWhite: 20,
        delta: 0,
        pv: ["e2e4", "e7e5"],
        suggestion: "",
        fenBefore: "",
        fenAfter: "",
        gamePhase: "opening",
        themes: ["fork"]
      },
      {
        ply: 2,
        side: "b",
        moveSan: "e5",
        moveUci: "e7e5",
        bestMoveUci: "e7e5",
        quality: "blunder",
        bestEval: 120,
        playedEval: -200,
        evalWhite: -200,
        delta: 320,
        pv: ["e7e5", "g1f3"],
        suggestion: "",
        fenBefore: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1",
        fenAfter: "rnbqkbnr/pppp1ppp/8/4p3/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 2",
        gamePhase: "opening",
        themes: ["hanging_piece"]
      }
    ],
    eloBefore: 600,
    eloAfter: 597,
    timeControl: { preset: "blitz", initialMs: 180000, incrementMs: 2000 }
  }
];

describe("lib/chess/training", () => {
  it("genere un plan d'entrainement coherent", () => {
    const plan = buildTrainingPlan(sampleHistory, 700);
    expect(plan.plan.length).toBeGreaterThan(0);
    expect(plan.weeklyTrend.games).toBe(1);
    expect(plan.recurringErrors.length).toBeGreaterThan(0);
  });

  it("genere des puzzles depuis les erreurs", () => {
    const puzzles = buildPuzzlesFromHistory(sampleHistory, 10);
    expect(puzzles.length).toBe(1);
    expect(puzzles[0].bestMoveUci).toBe("e7e5");
  });

  it("met a jour la repetition espacee", () => {
    const puzzles = buildPuzzlesFromHistory(sampleHistory, 10);
    const updated = updatePuzzleReviewSchedule(puzzles[0], true);
    expect(updated.repetition).toBe(1);
    expect(updated.intervalDays).toBe(2);
  });
});
