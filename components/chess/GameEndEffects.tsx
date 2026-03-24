"use client";

import clsx from "clsx";
import { GameResult } from "@/lib/types";

interface GameEndEffectsProps {
  visible: boolean;
  result: GameResult | null;
}

export function GameEndEffects({ visible, result }: GameEndEffectsProps) {
  if (!visible || !result) {
    return null;
  }

  if (result === "win") {
    return (
      <div className="endfx-overlay endfx-win" aria-hidden>
        <div className="endfx-vignette" />
        <div className="endfx-confetti">
          {Array.from({ length: 18 }).map((_, index) => (
            <span key={`confetti-${index}`} className="endfx-confetti-piece" style={{ left: `${(index * 97) % 100}%` }} />
          ))}
        </div>
        <div className="endfx-title">Victoire</div>
      </div>
    );
  }

  if (result === "loss") {
    return (
      <div className={clsx("endfx-overlay", "endfx-loss")} aria-hidden>
        <div className="endfx-vignette" />
        <div className="endfx-title">Defaite...</div>
      </div>
    );
  }

  return (
    <div className={clsx("endfx-overlay", "endfx-draw")} aria-hidden>
      <div className="endfx-vignette" />
      <div className="endfx-title">Nulle</div>
    </div>
  );
}

