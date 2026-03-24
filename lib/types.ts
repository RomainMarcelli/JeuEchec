// Shared domain types used by UI, API routes and analysis pipeline.
export type GameResult = "win" | "loss" | "draw";
export type MoveQuality = "best" | "excellent" | "good" | "inaccuracy" | "mistake" | "blunder" | "brilliant";

export interface EngineResult {
  bestMove: string;
  scoreCp: number;
  mate: number | null;
  pv: string[];
}

export interface EngineRequest {
  fen: string;
  depth?: number;
  movetime?: number;
  multipv?: number;
  skillLevel?: number;
  elo?: number;
}

export interface MoveAnalysis {
  ply: number;
  side: "w" | "b";
  moveSan: string;
  moveUci: string;
  bestMoveUci: string;
  quality: MoveQuality;
  bestEval: number;
  playedEval: number;
  evalWhite: number;
  delta: number;
  pv: string[];
  suggestion: string;
  fenBefore: string;
  fenAfter: string;
}

export interface StoredGame {
  id: number;
  createdAt: string;
  result: GameResult;
  botElo: number;
  playerColor: string;
  opening: string | null;
  pgn: string;
  moves: string[];
  analysis: MoveAnalysis[];
  eloBefore: number;
  eloAfter: number;
}

export interface ProfileResponse {
  id: number;
  initialElo: number;
  currentElo: number;
}

export interface AuthUser {
  id: number;
  username: string;
  email: string;
}

export interface AuthMeResponse {
  user: AuthUser;
}
