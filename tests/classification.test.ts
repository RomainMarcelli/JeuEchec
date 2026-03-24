import { describe, expect, it } from "vitest";
import { classifyMove, normalizeEval, qualityLabel } from "@/lib/chess/classification";

describe("lib/chess/classification", () => {
  it("normalise les scores mat en centipawns", () => {
    expect(normalizeEval(25, null)).toBe(25);
    expect(normalizeEval(0, 3)).toBe(9700);
    expect(normalizeEval(0, -2)).toBe(-9800);
  });

  it("detecte un coup brillant sur sacrifice de materiel", () => {
    const quality = classifyMove({
      delta: 10,
      isBestMove: false,
      bestEval: 80,
      playedEval: 70,
      side: "w",
      fenBefore: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      fenAfter: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR b KQkq - 0 1"
    });

    expect(quality).toBe("brilliant");
  });

  it("classe les qualites selon les seuils de delta", () => {
    const base = {
      isBestMove: false,
      bestEval: 40,
      playedEval: 35,
      side: "w" as const,
      fenBefore: "4k3/8/8/8/8/8/8/4K3 w - - 0 1",
      fenAfter: "4k3/8/8/8/8/8/8/4K3 b - - 0 1"
    };

    expect(classifyMove({ ...base, delta: 10 })).toBe("excellent");
    expect(classifyMove({ ...base, delta: 50 })).toBe("good");
    expect(classifyMove({ ...base, delta: 120 })).toBe("inaccuracy");
    expect(classifyMove({ ...base, delta: 250 })).toBe("mistake");
    expect(classifyMove({ ...base, delta: 500 })).toBe("blunder");
    expect(classifyMove({ ...base, delta: 650 })).toBe("miss");
    expect(classifyMove({ ...base, delta: 5, isBestMove: true })).toBe("best");
  });

  it("mappe les labels lisibles", () => {
    expect(qualityLabel("best")).toBe("Meilleur coup");
    expect(qualityLabel("excellent")).toBe("Excellent");
    expect(qualityLabel("good")).toBe("Bon");
    expect(qualityLabel("inaccuracy")).toBe("Imprecision");
    expect(qualityLabel("mistake")).toBe("Erreur");
    expect(qualityLabel("blunder")).toBe("Gaffe");
    expect(qualityLabel("brilliant")).toBe("Brillant");
    expect(qualityLabel("miss")).toBe("Rate");
  });
});
