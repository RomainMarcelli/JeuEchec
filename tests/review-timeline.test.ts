import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { isPlayerMoveInReview, reviewBadgeLabel } from "@/lib/chess/review";
import { MoveAnalysis } from "@/lib/types";

const SAMPLE_ROW_WHITE: MoveAnalysis = {
  ply: 1,
  side: "w",
  moveSan: "e4",
  moveUci: "e2e4",
  bestMoveUci: "e2e4",
  quality: "best",
  bestEval: 30,
  playedEval: 30,
  evalWhite: 30,
  delta: 0,
  pv: [],
  suggestion: "",
  fenBefore: "start",
  fenAfter: "after-e4"
};

const SAMPLE_ROW_BLACK: MoveAnalysis = {
  ...SAMPLE_ROW_WHITE,
  ply: 2,
  side: "b",
  moveSan: "e5",
  moveUci: "e7e5",
  bestMoveUci: "e7e5",
  quality: "good",
  bestEval: -20,
  playedEval: -10,
  evalWhite: 10,
  delta: 10,
  fenBefore: "after-e4",
  fenAfter: "after-e5"
};

describe("lib/chess/review", () => {
  it("marque les coups adverses quand playerOnlyInsights est actif", () => {
    const visible = isPlayerMoveInReview(SAMPLE_ROW_BLACK, "w", true);
    const badge = reviewBadgeLabel(SAMPLE_ROW_BLACK, "w", true);

    assert.equal(visible, false);
    assert.equal(badge, "opponent");
  });

  it("garde l'analyse detaillee pour les coups du joueur", () => {
    const visible = isPlayerMoveInReview(SAMPLE_ROW_WHITE, "w", true);
    const badge = reviewBadgeLabel(SAMPLE_ROW_WHITE, "w", true);

    assert.equal(visible, true);
    assert.equal(badge, "player");
  });

  it("en mode complet, tous les coups restent analyses", () => {
    assert.equal(isPlayerMoveInReview(SAMPLE_ROW_BLACK, "w", false), true);
    assert.equal(reviewBadgeLabel(SAMPLE_ROW_BLACK, "w", false), "player");
  });
});
