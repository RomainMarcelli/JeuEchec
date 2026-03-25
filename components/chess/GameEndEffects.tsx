"use client";

import { CSSProperties } from "react";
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
    const confettiPieces = Array.from({ length: 36 }).map((_, index) => ({
      id: `confetti-${index}`,
      left: `${(index * 37) % 100}%`,
      delay: `${(index % 10) * 0.06}s`,
      duration: `${1.65 + (index % 6) * 0.14}s`,
      rotate: `${(index % 2 === 0 ? 1 : -1) * (12 + (index % 7) * 6)}deg`
    }));

    return (
      <div className="endfx-overlay endfx-win" aria-hidden>
        <div className="endfx-vignette" />
        <div className="endfx-burst" />
        <div className="endfx-confetti">
          {confettiPieces.map((piece) => (
            <span
              key={piece.id}
              className="endfx-confetti-piece"
              style={{
                left: piece.left,
                animationDelay: piece.delay,
                animationDuration: piece.duration,
                // Donne a chaque confetti une trajectoire de rotation differente.
                "--endfx-tilt": piece.rotate
              } as CSSProperties}
            />
          ))}
        </div>
        <div className="endfx-title-wrap">
          <div className="endfx-kicker">Partie terminee</div>
          <div className="endfx-title">Victoire</div>
        </div>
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

