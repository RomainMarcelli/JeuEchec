import { TimeControl, TimeControlPreset } from "@/lib/types";

export const DEFAULT_TIME_CONTROL: TimeControl = {
  preset: "unlimited",
  initialMs: 0,
  incrementMs: 0
};

export const TIME_CONTROL_PRESETS: Record<TimeControlPreset, TimeControl> = {
  unlimited: { preset: "unlimited", initialMs: 0, incrementMs: 0 },
  bullet: { preset: "bullet", initialMs: 60_000, incrementMs: 0 },
  blitz: { preset: "blitz", initialMs: 180_000, incrementMs: 2_000 },
  rapid: { preset: "rapid", initialMs: 600_000, incrementMs: 5_000 },
  classical: { preset: "classical", initialMs: 1_800_000, incrementMs: 10_000 },
  custom: { preset: "custom", initialMs: 420_000, incrementMs: 3_000 }
};

function normalizePreset(value: unknown): TimeControlPreset | null {
  if (value === "unlimited" || value === "bullet" || value === "blitz" || value === "rapid" || value === "classical" || value === "custom") {
    return value;
  }
  return null;
}

export function sanitizeTimeControl(input: unknown, fallback: TimeControl = DEFAULT_TIME_CONTROL): TimeControl {
  const fallbackPreset = TIME_CONTROL_PRESETS[fallback.preset] ?? DEFAULT_TIME_CONTROL;

  let raw: unknown = input;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return fallbackPreset;
    }
  }

  if (!raw || typeof raw !== "object") {
    return fallbackPreset;
  }

  const value = raw as Partial<TimeControl>;
  const preset = normalizePreset(value.preset);
  if (!preset) {
    return fallbackPreset;
  }

  if (preset === "unlimited") {
    return TIME_CONTROL_PRESETS.unlimited;
  }

  const presetDefaults = TIME_CONTROL_PRESETS[preset];
  const minInitialMs = preset === "custom" ? 60_000 : 30_000;
  const initialMs = Math.max(minInitialMs, Math.min(7_200_000, Number(value.initialMs ?? presetDefaults.initialMs)));
  const incrementMs = Math.max(0, Math.min(30_000, Number(value.incrementMs ?? presetDefaults.incrementMs)));

  return {
    preset,
    initialMs,
    incrementMs
  };
}
