import { describe, expect, it } from "vitest";
import { applyEloResult, computeEloDelta } from "@/lib/elo";

describe("lib/elo", () => {
  it("calcule le delta attendu par resultat", () => {
    expect(computeEloDelta("win")).toBe(3);
    expect(computeEloDelta("loss")).toBe(-3);
    expect(computeEloDelta("draw")).toBe(1);
  });

  it("applique le resultat sur l'ELO", () => {
    expect(applyEloResult(1200, "win")).toBe(1203);
    expect(applyEloResult(1200, "loss")).toBe(1197);
    expect(applyEloResult(1200, "draw")).toBe(1201);
  });

  it("respecte la borne minimale", () => {
    expect(applyEloResult(600, "loss")).toBe(600);
  });
});
