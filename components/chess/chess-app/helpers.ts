"use client";

import { Chess, Move, Square } from "chess.js";
import { PlayerColorPreference } from "@/components/chess/settings/ColorSelector";
import { NetworkConnectionState, NetworkQualityGrade } from "@/lib/network-quality";
import { TIME_CONTROL_PRESETS } from "@/lib/time-control";
import { GameResult, LiveGameState, MoveAnalysis, StoredGame, TimeControl } from "@/lib/types";

export type TargetHint = {
  to: Square;
  capture: boolean;
};

export type CapturedState = {
  byWhite: string[];
  byBlack: string[];
  whiteAdvantage: number;
  blackAdvantage: number;
};

export type PremoveChoice = {
  from: Square;
  to: Square;
  promotion?: "q" | "r" | "b" | "n";
};

export interface ClockState {
  whiteMs: number;
  blackMs: number;
  active: "w" | "b";
}

export interface NetworkQualityState {
  connection: NetworkConnectionState;
  latencyMs: number | null;
  jitterMs: number | null;
  grade: NetworkQualityGrade;
}

export type PersistedGameState = {
  userId: number;
  liveGameId: string | null;
  liveReconnectToken: string | null;
  botElo: number;
  moves: string[];
  analysis: MoveAnalysis[];
  analysisPly: number | null;
  analysisPreviewMode: "played" | "best";
  lastReplayMoves: string[];
  gameResult: GameResult | null;
  finalized: boolean;
  timeControl?: TimeControl;
  clockState?: ClockState;
  premove?: PremoveChoice | null;
  forcedResult?: GameResult | null;
  preferredPlayerColor?: PlayerColorPreference;
  currentPlayerColor?: "white" | "black";
};

export interface AuthFormState {
  username: string;
  email: string;
  password: string;
}

export interface BestMoveCoachState {
  ply: number;
  bestMove: string;
  reason: string;
}

export interface NextGameConfig {
  playerColorPreference: PlayerColorPreference;
  timeControl: TimeControl;
}

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9
};

const START_COUNTS: Record<string, number> = {
  p: 8,
  n: 2,
  b: 2,
  r: 2,
  q: 1
};

export function normalizePlayableElo(value: number): number {
  if (!Number.isFinite(value)) {
    return 600;
  }
  return Math.max(600, Math.min(2800, Math.round(value)));
}

export function buildInitialClock(timeControl: TimeControl): ClockState {
  return {
    whiteMs: timeControl.initialMs,
    blackMs: timeControl.initialMs,
    active: "w"
  };
}

export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function formatTimeControlBadge(timeControl: TimeControl): string {
  if (timeControl.preset === "unlimited") {
    return "ILLIMITE";
  }
  const minutes = Math.max(0, Math.floor(timeControl.initialMs / 60000));
  const increment = Math.max(0, Math.floor(timeControl.incrementMs / 1000));
  const label = timeControl.preset === "custom" ? "PERSO" : timeControl.preset.toUpperCase();
  return `${label} ${minutes}+${increment}`;
}

export function formatTimeControlDisplay(timeControl: TimeControl): string {
  if (timeControl.preset === "unlimited") {
    return "Illimite";
  }
  return `${Math.floor(timeControl.initialMs / 60000)}+${Math.floor(timeControl.incrementMs / 1000)}`;
}

export function getBotConfig(elo: number) {
  const clamped = normalizePlayableElo(elo);
  const ratio = (clamped - 600) / 2200;
  return {
    skillLevel: Math.round(2 + ratio * 10),
    depth: Math.round(4 + ratio * 4),
    movetime: Math.round(35 + ratio * 165)
  };
}

export function toUci(move: Move): string {
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}

export function getGameResultFromPlayerPerspective(game: Chess, playerColor: "white" | "black", forcedResult?: GameResult | null): GameResult {
  if (forcedResult) {
    return forcedResult;
  }
  if (game.isCheckmate()) {
    const winner = game.turn() === "b" ? "w" : "b";
    const playerSide = playerColor === "black" ? "b" : "w";
    return winner === playerSide ? "win" : "loss";
  }
  return "draw";
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  if (!response.ok) {
    let details = "";
    try {
      const payload = (await response.json()) as { message?: string; error?: string };
      const message = payload?.message?.trim();
      const error = payload?.error?.trim();
      if (message || error) {
        details = `${message ?? ""}${message && error ? " - " : ""}${error ?? ""}`;
      }
    } catch {
      // Keep default generic message.
    }
    throw new Error(details ? `Erreur API (${response.status}): ${details}` : `Erreur API (${response.status})`);
  }
  return (await response.json()) as T;
}

export function parseUci(uci: string): { from: Square; to: Square; promotion?: "q" | "r" | "b" | "n" } | null {
  if (!uci || uci.length < 4) {
    return null;
  }
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) {
    return null;
  }
  const promotion = uci[4];
  return {
    from: uci.slice(0, 2) as Square,
    to: uci.slice(2, 4) as Square,
    promotion: promotion && ["q", "r", "b", "n"].includes(promotion) ? (promotion as "q" | "r" | "b" | "n") : undefined
  };
}

export function replayFromUciMoves(moves: string[]): Chess {
  const replay = new Chess();
  for (const uci of moves) {
    const parsed = parseUci(uci);
    if (!parsed) {
      continue;
    }
    replay.move(parsed);
  }
  return replay;
}

export function coerceLiveGame(raw: unknown): LiveGameState | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const value = raw as Partial<LiveGameState>;
  if (!value.id || !value.reconnectToken || !value.fen || !value.turn) {
    return null;
  }

  return {
    id: value.id,
    reconnectToken: value.reconnectToken,
    status: value.status ?? "active",
    playerColor: value.playerColor ?? "white",
    timeControl: value.timeControl ?? TIME_CONTROL_PRESETS.blitz,
    fen: value.fen,
    moves: Array.isArray(value.moves) ? value.moves : [],
    clockWhiteMs: Number(value.clockWhiteMs ?? 0),
    clockBlackMs: Number(value.clockBlackMs ?? 0),
    turn: value.turn,
    lastMoveAt: value.lastMoveAt ?? new Date().toISOString(),
    createdAt: value.createdAt ?? new Date().toISOString(),
    updatedAt: value.updatedAt ?? new Date().toISOString()
  };
}

export function createFenWithTurn(fen: string, turn: "w" | "b"): string {
  const parts = fen.split(" ");
  if (parts.length < 2) {
    return fen;
  }
  parts[1] = turn;
  return parts.join(" ");
}

export function buildReviewFen(moves: string[], ply: number): string {
  const replay = new Chess();
  for (let i = 0; i < Math.min(ply, moves.length); i += 1) {
    const parsed = parseUci(moves[i]);
    if (!parsed) {
      continue;
    }
    try {
      replay.move(parsed);
    } catch {
      // Keep replay resilient when a historical move is corrupted.
      continue;
    }
  }
  return replay.fen();
}

export function deriveSanMoves(storedGame: StoredGame | null): string[] {
  if (!storedGame) {
    return [];
  }
  if (storedGame.analysis.length === storedGame.moves.length) {
    return storedGame.analysis.map((row) => row.moveSan);
  }

  const replay = new Chess();
  const san: string[] = [];
  for (const uci of storedGame.moves) {
    const parsed = parseUci(uci);
    if (!parsed) {
      san.push(uci);
      continue;
    }
    try {
      const move = replay.move(parsed);
      san.push(move?.san ?? uci);
    } catch {
      san.push(uci);
    }
  }
  return san;
}

export function computeCapturedState(fen: string): CapturedState {
  const chess = new Chess(fen);
  const current = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 }
  };

  chess
    .board()
    .flat()
    .forEach((piece) => {
      if (!piece || piece.type === "k") {
        return;
      }
      current[piece.color][piece.type] += 1;
    });

  const priority = ["q", "r", "b", "n", "p"];
  const capturedByWhite: string[] = [];
  const capturedByBlack: string[] = [];

  for (const piece of priority) {
    const blackMissing = START_COUNTS[piece] - current.b[piece as keyof typeof current.b];
    const whiteMissing = START_COUNTS[piece] - current.w[piece as keyof typeof current.w];

    for (let i = 0; i < blackMissing; i += 1) {
      capturedByWhite.push(piece);
    }
    for (let i = 0; i < whiteMissing; i += 1) {
      capturedByBlack.push(piece);
    }
  }

  const whiteMaterial = capturedByWhite.reduce((sum, piece) => sum + PIECE_VALUES[piece], 0);
  const blackMaterial = capturedByBlack.reduce((sum, piece) => sum + PIECE_VALUES[piece], 0);

  return {
    byWhite: capturedByWhite,
    byBlack: capturedByBlack,
    whiteAdvantage: Math.max(0, whiteMaterial - blackMaterial),
    blackAdvantage: Math.max(0, blackMaterial - whiteMaterial)
  };
}
