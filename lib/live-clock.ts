import { TimeControl } from "@/lib/types";

export type LiveGameStatus = "active" | "finished" | "aborted";

export interface ClockComputationInput {
  clockWhiteMs: number;
  clockBlackMs: number;
  turn: "w" | "b";
  lastMoveAt: string;
  status: LiveGameStatus;
  hasClock?: boolean;
}

export interface ClockComputationResult {
  clockWhiteMs: number;
  clockBlackMs: number;
  turn: "w" | "b";
  timedOutSide: "w" | "b" | null;
  nowIso: string;
  elapsedSinceLastMoveMs: number;
}

function parseTimestampToMs(value: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    return Date.now();
  }
  return parsed;
}

export function computeAuthoritativeClock(input: ClockComputationInput, nowMs = Date.now()): ClockComputationResult {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const nowIso = new Date(now).toISOString();

  if (input.status !== "active" || input.hasClock === false) {
    return {
      clockWhiteMs: Math.max(0, input.clockWhiteMs),
      clockBlackMs: Math.max(0, input.clockBlackMs),
      turn: input.turn,
      timedOutSide: null,
      nowIso,
      elapsedSinceLastMoveMs: 0
    };
  }

  const elapsed = Math.max(0, now - parseTimestampToMs(input.lastMoveAt));
  let clockWhiteMs = Math.max(0, input.clockWhiteMs);
  let clockBlackMs = Math.max(0, input.clockBlackMs);
  let timedOutSide: "w" | "b" | null = null;

  if (input.turn === "w") {
    clockWhiteMs = Math.max(0, clockWhiteMs - elapsed);
    if (clockWhiteMs === 0) {
      timedOutSide = "w";
    }
  } else {
    clockBlackMs = Math.max(0, clockBlackMs - elapsed);
    if (clockBlackMs === 0) {
      timedOutSide = "b";
    }
  }

  return {
    clockWhiteMs,
    clockBlackMs,
    turn: input.turn,
    timedOutSide,
    nowIso,
    elapsedSinceLastMoveMs: elapsed
  };
}

export function applyIncrementAfterMove(
  clock: ClockComputationResult,
  mover: "w" | "b",
  timeControl: TimeControl
): {
  clockWhiteMs: number;
  clockBlackMs: number;
  turn: "w" | "b";
} {
  const incrementMs = Math.max(0, Number(timeControl.incrementMs ?? 0));

  if (mover === "w") {
    return {
      clockWhiteMs: Math.max(0, clock.clockWhiteMs + incrementMs),
      clockBlackMs: clock.clockBlackMs,
      turn: "b"
    };
  }

  return {
    clockWhiteMs: clock.clockWhiteMs,
    clockBlackMs: Math.max(0, clock.clockBlackMs + incrementMs),
    turn: "w"
  };
}
