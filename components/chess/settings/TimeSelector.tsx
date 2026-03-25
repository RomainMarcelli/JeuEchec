"use client";

import clsx from "clsx";
import { TimeControlPreset } from "@/lib/types";

interface TimeSelectorProps {
  value: TimeControlPreset;
  onChange: (preset: TimeControlPreset) => void;
}

const PRESETS: Array<{ key: TimeControlPreset; label: string }> = [
  { key: "unlimited", label: "Illimite" },
  { key: "bullet", label: "Bullet" },
  { key: "blitz", label: "Blitz" },
  { key: "rapid", label: "Rapid" },
  { key: "classical", label: "Classique" },
  { key: "custom", label: "Personnalise" }
];

export function TimeSelector({ value, onChange }: TimeSelectorProps) {
  return (
    <div className="settings-pill-row" role="radiogroup" aria-label="Cadence">
      {PRESETS.map((preset) => (
        <button
          key={preset.key}
          type="button"
          className={clsx("settings-pill-btn", value === preset.key && "settings-pill-btn-active")}
          aria-pressed={value === preset.key}
          onClick={() => onChange(preset.key)}
        >
          {preset.label}
        </button>
      ))}
    </div>
  );
}

