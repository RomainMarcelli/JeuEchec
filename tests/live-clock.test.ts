import { describe, expect, it } from "vitest";
import { applyIncrementAfterMove, computeAuthoritativeClock } from "@/lib/live-clock";

describe("lib/live-clock", () => {
  it("deduit le temps du camp au trait", () => {
    const now = Date.now();
    const result = computeAuthoritativeClock(
      {
        clockWhiteMs: 180_000,
        clockBlackMs: 180_000,
        turn: "w",
        lastMoveAt: new Date(now - 3_200).toISOString(),
        status: "active"
      },
      now
    );

    expect(result.clockWhiteMs).toBe(176_800);
    expect(result.clockBlackMs).toBe(180_000);
    expect(result.timedOutSide).toBeNull();
  });

  it("detecte un timeout quand le temps est ecoule", () => {
    const now = Date.now();
    const result = computeAuthoritativeClock(
      {
        clockWhiteMs: 2_000,
        clockBlackMs: 9_000,
        turn: "w",
        lastMoveAt: new Date(now - 5_000).toISOString(),
        status: "active"
      },
      now
    );

    expect(result.clockWhiteMs).toBe(0);
    expect(result.timedOutSide).toBe("w");
  });

  it("applique l'increment apres un coup", () => {
    const updated = applyIncrementAfterMove(
      {
        clockWhiteMs: 25_000,
        clockBlackMs: 40_000,
        turn: "w",
        timedOutSide: null,
        nowIso: new Date().toISOString(),
        elapsedSinceLastMoveMs: 0
      },
      "w",
      { preset: "blitz", initialMs: 180_000, incrementMs: 2_000 }
    );

    expect(updated.clockWhiteMs).toBe(27_000);
    expect(updated.clockBlackMs).toBe(40_000);
    expect(updated.turn).toBe("b");
  });

  it("ne decremente pas en temps illimite", () => {
    const now = Date.now();
    const result = computeAuthoritativeClock(
      {
        clockWhiteMs: 0,
        clockBlackMs: 0,
        turn: "w",
        lastMoveAt: new Date(now - 25_000).toISOString(),
        status: "active",
        hasClock: false
      },
      now
    );

    expect(result.clockWhiteMs).toBe(0);
    expect(result.clockBlackMs).toBe(0);
    expect(result.timedOutSide).toBeNull();
  });
});
