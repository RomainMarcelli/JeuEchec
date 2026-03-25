// Shared domain types used by UI, API routes and analysis pipeline.
export type GameResult = "win" | "loss" | "draw";
// "book" represente un coup theorique d'ouverture affiche a part dans le resume.
export type MoveQuality = "best" | "great" | "excellent" | "good" | "book" | "inaccuracy" | "mistake" | "blunder" | "brilliant" | "miss";
export type AnalysisScope = "player" | "all";
export type GamePhase = "opening" | "middlegame" | "endgame";
export type TacticalTheme = "fork" | "pin" | "skewer" | "hanging_piece" | "exposed_king" | "overload";

export type TimeControlPreset = "unlimited" | "bullet" | "blitz" | "rapid" | "classical" | "custom";

export interface TimeControl {
  preset: TimeControlPreset;
  initialMs: number;
  incrementMs: number;
}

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
  gamePhase?: GamePhase;
  themes?: TacticalTheme[];
  explanation?: string;
  bestMoveReason?: string;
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
  timeControl?: TimeControl | null;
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

export interface LiveGameState {
  id: string;
  reconnectToken: string;
  fen: string;
  moves: string[];
  status: "active" | "finished" | "aborted";
  playerColor: "white" | "black";
  timeControl: TimeControl;
  clockWhiteMs: number;
  clockBlackMs: number;
  turn: "w" | "b";
  lastMoveAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface MoveCommitResult {
  game: LiveGameState;
  legal: boolean;
  appliedMoveUci: string | null;
}

export interface TrainingPlanItem {
  id: string;
  category: "opening" | "tactic" | "endgame" | "time";
  title: string;
  description: string;
  intensity: "low" | "medium" | "high";
}

export interface TrainingPlanResponse {
  generatedAt: string;
  weeklyTrend: {
    games: number;
    wins: number;
    losses: number;
    draws: number;
    eloDelta: number;
  };
  recurringErrors: Array<{
    label: string;
    count: number;
  }>;
  plan: TrainingPlanItem[];
}

export interface PuzzlePayload {
  id: string;
  fen: string;
  sideToMove: "w" | "b";
  bestMoveUci: string;
  themes: TacticalTheme[];
  sourceGameId: number;
  sourcePly: number;
  nextReviewAt: string;
  intervalDays: number;
  repetition: number;
}
