import { describe, expect, it } from "vitest";
import { DEFAULT_TIME_CONTROL, sanitizeTimeControl, TIME_CONTROL_PRESETS } from "@/lib/time-control";

describe("lib/time-control", () => {
  it("retourne illimite par defaut", () => {
    expect(sanitizeTimeControl(undefined)).toEqual(DEFAULT_TIME_CONTROL);
  });

  it("parse un preset standard", () => {
    expect(sanitizeTimeControl({ preset: "blitz", initialMs: 180000, incrementMs: 2000 })).toEqual(TIME_CONTROL_PRESETS.blitz);
  });

  it("accepte une chaine JSON stockee en BDD", () => {
    const parsed = sanitizeTimeControl(JSON.stringify({ preset: "rapid", initialMs: 600000, incrementMs: 5000 }));
    expect(parsed).toEqual(TIME_CONTROL_PRESETS.rapid);
  });

  it("force illimite a des clocks nulles", () => {
    const parsed = sanitizeTimeControl({ preset: "unlimited", initialMs: 999999, incrementMs: 999 });
    expect(parsed).toEqual(TIME_CONTROL_PRESETS.unlimited);
  });

  it("accepte un temps personnalise", () => {
    const parsed = sanitizeTimeControl({ preset: "custom", initialMs: 420000, incrementMs: 3000 });
    expect(parsed).toEqual({ preset: "custom", initialMs: 420000, incrementMs: 3000 });
  });
});
