"use client";

import clsx from "clsx";

interface CustomTimePanelProps {
  open: boolean;
  minutes: string;
  increment: string;
  onMinutesChange: (value: string) => void;
  onIncrementChange: (value: string) => void;
}

export function CustomTimePanel({ open, minutes, increment, onMinutesChange, onIncrementChange }: CustomTimePanelProps) {
  return (
    <div className={clsx("settings-custom-panel", open && "settings-custom-panel-open")} aria-hidden={!open}>
      <div className="settings-custom-grid">
        <label className="settings-input-wrap" htmlFor="custom-minutes-input">
          <span>Minutes</span>
          <input
            id="custom-minutes-input"
            type="number"
            min={1}
            max={120}
            step={1}
            className="settings-input"
            value={minutes}
            onChange={(event) => onMinutesChange(event.target.value)}
          />
        </label>
        <label className="settings-input-wrap" htmlFor="custom-increment-input">
          <span>Increment (s)</span>
          <input
            id="custom-increment-input"
            type="number"
            min={0}
            max={30}
            step={1}
            className="settings-input"
            value={increment}
            onChange={(event) => onIncrementChange(event.target.value)}
          />
        </label>
      </div>
    </div>
  );
}

