import { describe, expect, it } from "vitest";
import { detectOpening } from "@/lib/openings";

describe("lib/openings", () => {
  it("retourne null sans coups", () => {
    expect(detectOpening([])).toBeNull();
  });

  it("detecte une ouverture connue", () => {
    expect(detectOpening(["e4", "e5", "Nf3", "Nc6", "Bb5"])).toBe("Espagnole (Ruy Lopez)");
    expect(detectOpening(["e4", "c5"])).toBe("Sicilienne");
  });

  it("ignore les suffixes SAN (+ # ? !)", () => {
    expect(detectOpening(["d4", "d5", "c4+"])).toBe("Gambit Dame");
  });

  it("retourne l'etat non repertorie pour ligne inconnue", () => {
    expect(detectOpening(["a3", "a6"])).toBe("Ouverture non repertoriee");
  });
});
