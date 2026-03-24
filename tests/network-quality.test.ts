import { describe, expect, it } from "vitest";
import { computeJitter, describeNetwork, gradeNetwork } from "@/lib/network-quality";

describe("lib/network-quality", () => {
  it("calcule le jitter moyen", () => {
    const jitter = computeJitter([30, 42, 36, 48]);
    expect(jitter).toBe(10);
  });

  it("attribue la bonne qualite reseau", () => {
    expect(gradeNetwork("connected", 42, 8)).toBe("excellent");
    expect(gradeNetwork("connected", 110, 18)).toBe("good");
    expect(gradeNetwork("connected", 180, 35)).toBe("fair");
    expect(gradeNetwork("connected", 320, 70)).toBe("poor");
    expect(gradeNetwork("disconnected", 30, 3)).toBe("offline");
  });

  it("retourne un libelle lisible", () => {
    expect(describeNetwork("excellent")).toBe("Excellent");
    expect(describeNetwork("offline")).toBe("Hors ligne");
  });
});
