import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { buildReviewFen, deriveSanMoves } from "@/components/chess/chess-app/helpers";
import { StoredGame } from "@/lib/types";

function makeStoredGame(partial: Partial<StoredGame>): StoredGame {
  return {
    id: 1,
    createdAt: new Date().toISOString(),
    result: "draw",
    botElo: 600,
    playerColor: "white",
    opening: null,
    pgn: "",
    moves: [],
    analysis: [],
    eloBefore: 600,
    eloAfter: 600,
    timeControl: null,
    ...partial
  };
}

describe("chess app helpers", () => {
  it("buildReviewFen ignore les coups UCI invalides sans throw", () => {
    const fen = buildReviewFen(["e2e4", "f8b4"], 2);
    assert.equal(typeof fen, "string");
    assert.ok(fen.length > 0);
  });

  it("deriveSanMoves reutilise l'analyse quand la longueur correspond", () => {
    const game = makeStoredGame({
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
          pv: [],
          suggestion: "",
          fenBefore: "",
          fenAfter: ""
        },
        {
          ply: 2,
          side: "b",
          moveSan: "e5",
          moveUci: "e7e5",
          bestMoveUci: "e7e5",
          quality: "best",
          bestEval: -20,
          playedEval: -20,
          evalWhite: 0,
          delta: 0,
          pv: [],
          suggestion: "",
          fenBefore: "",
          fenAfter: ""
        }
      ]
    });

    const san = deriveSanMoves(game);
    assert.deepEqual(san, ["e4", "e5"]);
  });

  it("deriveSanMoves reste robuste si un coup UCI est invalide", () => {
    const game = makeStoredGame({
      moves: ["e2e4", "xxxx", "e7e5"],
      analysis: []
    });

    const san = deriveSanMoves(game);
    assert.equal(san[0], "e4");
    assert.equal(san[1], "xxxx");
    assert.equal(san[2], "e5");
  });
});

