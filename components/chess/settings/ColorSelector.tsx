"use client";

import clsx from "clsx";

export type PlayerColorPreference = "white" | "black" | "random";

interface ColorSelectorProps {
  value: PlayerColorPreference;
  onChange: (value: PlayerColorPreference) => void;
}

const OPTIONS: Array<{ key: PlayerColorPreference; label: string; hint: string; icon: string; testId: string }> = [
  { key: "white", label: "Blancs", hint: "Tu commences la partie", icon: "♔", testId: "settings-color-white" },
  { key: "black", label: "Noirs", hint: "Le bot commence", icon: "♚", testId: "settings-color-black" },
  { key: "random", label: "Aleatoire", hint: "La couleur est tiree au sort", icon: "⚖", testId: "settings-color-random" }
];

export function ColorSelector({ value, onChange }: ColorSelectorProps) {
  return (
    <div className="settings-color-grid">
      {OPTIONS.map((option) => {
        const active = value === option.key;
        return (
          <button
            key={option.key}
            type="button"
            data-testid={option.testId}
            className={clsx("settings-color-card", active && "settings-color-card-active")}
            onClick={() => onChange(option.key)}
          >
            <span className="settings-color-icon" aria-hidden>
              {option.icon}
            </span>
            <span className="settings-color-text">
              <strong>{option.label}</strong>
              <small>{option.hint}</small>
            </span>
          </button>
        );
      })}
    </div>
  );
}

