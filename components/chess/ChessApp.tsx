"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Chess, Move, Square } from "chess.js";
import clsx from "clsx";
import { PromotionDialog } from "@/components/chess/PromotionDialog";
import { GameEndEffects } from "@/components/chess/GameEndEffects";
import { PostGameInsightsModal } from "@/components/chess/PostGameInsightsModal";
import { LeftSidebar, type AppSection } from "@/components/chess/LeftSidebar";
import { AdvantageBar } from "@/components/chess/AdvantageBar";
import { CapturedPieces } from "@/components/chess/CapturedPieces";
import { ReviewTimeline } from "@/components/chess/ReviewTimeline";
import { EvaluationChart } from "@/components/chess/EvaluationChart";
import { analyzeGame, explainBestMoveChoice, formatBestMoveUci, summarizeAnalysis } from "@/lib/chess/analysis";
import { detectOpening } from "@/lib/openings";
import { playSound, setSoundEnabled } from "@/lib/sounds";
import { stockfishClient } from "@/lib/stockfish/client";
import { AuthUser, GameResult, MoveAnalysis, ProfileResponse, StoredGame } from "@/lib/types";

const Chessboard = dynamic(() => import("react-chessboard").then((module) => module.Chessboard), {
  ssr: false
});

const DEFAULT_BOT_ELO = Number(process.env.NEXT_PUBLIC_DEFAULT_BOT_ELO ?? "600");
const ENGINE_DEBUG = process.env.NEXT_PUBLIC_ENGINE_DEBUG === "1";
const HISTORY_RESET_KEY = "echec-history-reset-v2";
const ANALYSIS_SCOPE_KEY = "echec-analysis-scope";
const ACTIVE_GAME_KEY = "echec-active-game-v1";

type PromotionChoice = {
  from: Square;
  to: Square;
  color: "w" | "b";
};

type TargetHint = {
  to: Square;
  capture: boolean;
};

type CapturedState = {
  byWhite: string[];
  byBlack: string[];
  whiteAdvantage: number;
  blackAdvantage: number;
};

type AnalysisScope = "player" | "all";

type PersistedGameState = {
  userId: number;
  botElo: number;
  moves: string[];
  analysis: MoveAnalysis[];
  analysisPly: number | null;
  analysisPreviewMode: "played" | "best";
  lastReplayMoves: string[];
  gameResult: GameResult | null;
  finalized: boolean;
};

function normalizePlayableElo(value: number): number {
  if (!Number.isFinite(value)) {
    return 600;
  }
  return Math.max(600, Math.min(2800, Math.round(value)));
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

function getBotConfig(elo: number) {
  const clamped = normalizePlayableElo(elo);
  const ratio = (clamped - 600) / 2200;
  return {
    skillLevel: Math.round(2 + ratio * 10),
    depth: Math.round(4 + ratio * 4),
    movetime: Math.round(35 + ratio * 165)
  };
}

function toUci(move: Move): string {
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}

function getGameResultFromWhitePerspective(game: Chess): GameResult {
  if (game.isCheckmate()) {
    return game.turn() === "b" ? "win" : "loss";
  }
  return "draw";
}


function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  if (!response.ok) {
    throw new Error(`Erreur API (${response.status})`);
  }
  return (await response.json()) as T;
}

function parseUci(uci: string): { from: Square; to: Square; promotion?: "q" | "r" | "b" | "n" } | null {
  if (!uci || uci.length < 4) {
    return null;
  }
  const promotion = uci[4];
  return {
    from: uci.slice(0, 2) as Square,
    to: uci.slice(2, 4) as Square,
    promotion: promotion && ["q", "r", "b", "n"].includes(promotion) ? (promotion as "q" | "r" | "b" | "n") : undefined
  };
}

function buildReviewFen(moves: string[], ply: number): string {
  const replay = new Chess();
  for (let i = 0; i < Math.min(ply, moves.length); i += 1) {
    const parsed = parseUci(moves[i]);
    if (!parsed) {
      continue;
    }
    replay.move(parsed);
  }
  return replay.fen();
}

function deriveSanMoves(storedGame: StoredGame | null): string[] {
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
    const move = replay.move(parsed);
    san.push(move?.san ?? uci);
  }
  return san;
}

function computeCapturedState(fen: string): CapturedState {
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


interface AuthFormState {
  username: string;
  email: string;
  password: string;
}

interface BestMoveCoachState {
  ply: number;
  bestMove: string;
  reason: string;
}

export function ChessApp() {
  const gameRef = useRef(new Chess());
  const finalizedRef = useRef(false);
  const isMountedRef = useRef(true);
  const botTurnIdRef = useRef(0);
  const boardStageRef = useRef<HTMLDivElement | null>(null);
  const hasRestoredGameRef = useRef(false);

  const [fen, setFen] = useState(gameRef.current.fen());
  const [moves, setMoves] = useState<Move[]>([]);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [targetHints, setTargetHints] = useState<TargetHint[]>([]);
  const [promotion, setPromotion] = useState<PromotionChoice | null>(null);

  const [botElo, setBotElo] = useState(normalizePlayableElo(Number.isFinite(DEFAULT_BOT_ELO) ? DEFAULT_BOT_ELO : 600));
  const [botThinking, setBotThinking] = useState(false);
  const [isReplaying, setIsReplaying] = useState(false);
  const [lastReplayMoves, setLastReplayMoves] = useState<string[]>([]);

  const [analysis, setAnalysis] = useState<MoveAnalysis[]>([]);
  const [analysisProgress, setAnalysisProgress] = useState<{ done: number; total: number } | null>(null);
  const [analysisPly, setAnalysisPly] = useState<number | null>(null);
  const [analysisPreviewMode, setAnalysisPreviewMode] = useState<"played" | "best">("played");
  const [analysisScope, setAnalysisScope] = useState<AnalysisScope>("player");
  const [liveEvalCp, setLiveEvalCp] = useState(0);

  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [history, setHistory] = useState<StoredGame[]>([]);
  const [eloInput, setEloInput] = useState("600");

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authForm, setAuthForm] = useState<AuthFormState>({ username: "", email: "", password: "" });

  const [error, setError] = useState<string | null>(null);
  const [isDark, setIsDark] = useState(true);
  const [isSoundOn, setIsSoundOn] = useState(false);

  const [showEndFx, setShowEndFx] = useState(false);
  const [gameResult, setGameResult] = useState<GameResult | null>(null);
  const [showInsights, setShowInsights] = useState(false);
  const [insightsView, setInsightsView] = useState<"summary" | "full">("summary");
  const [bestMoveCoach, setBestMoveCoach] = useState<BestMoveCoachState | null>(null);

  const [activeSection, setActiveSection] = useState<AppSection>("play");
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [boardSize, setBoardSize] = useState(680);

  const [reviewGame, setReviewGame] = useState<StoredGame | null>(null);
  const [reviewPly, setReviewPly] = useState(0);
  const [isResettingHistory, setIsResettingHistory] = useState(false);

  const isReviewMode = Boolean(reviewGame);

  const refreshState = useCallback(() => {
    if (!isMountedRef.current) {
      return;
    }
    setFen(gameRef.current.fen());
    setMoves(gameRef.current.history({ verbose: true }));
  }, []);

  const loadProfile = useCallback(async () => {
    const profileData = await fetchJson<ProfileResponse>("/api/profile");
    setProfile(profileData);
  }, []);

  const loadHistory = useCallback(async () => {
    const games = await fetchJson<StoredGame[]>("/api/games");
    setHistory(games);
  }, []);

  const reloadPlayerData = useCallback(async () => {
    await Promise.all([loadProfile(), loadHistory()]);
  }, [loadHistory, loadProfile]);

  useEffect(() => {
    isMountedRef.current = true;

    const bootstrap = async () => {
      try {
        const meResponse = await fetch("/api/auth/me", { cache: "no-store" });
        if (!meResponse.ok) {
          setAuthUser(null);
          setProfile(null);
          setHistory([]);
          return;
        }

        const me = (await meResponse.json()) as { user: AuthUser };
        setAuthUser(me.user);
        await reloadPlayerData();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Impossible de charger les donnees initiales.");
      } finally {
        setAuthLoading(false);
      }
    };

    void bootstrap();

    return () => {
      isMountedRef.current = false;
      stockfishClient.dispose();
    };
  }, [reloadPlayerData]);

  useEffect(() => {
    if (!authUser) {
      return;
    }

    const shouldReset = window.localStorage.getItem(HISTORY_RESET_KEY) !== "done";
    if (!shouldReset) {
      return;
    }

    let cancelled = false;
    const resetOnce = async () => {
      try {
        await fetchJson<{ ok: true; deleted: number }>("/api/games", { method: "DELETE" });
        if (!cancelled) {
          await loadHistory();
        }
      } catch {
        // Skip hard failure on first run.
      } finally {
        window.localStorage.setItem(HISTORY_RESET_KEY, "done");
      }
    };

    void resetOnce();

    return () => {
      cancelled = true;
    };
  }, [authUser, loadHistory]);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("echec-theme");
    const dark = savedTheme ? savedTheme === "dark" : true;
    setIsDark(dark);
    document.documentElement.classList.toggle("dark", dark);

    const savedSound = window.localStorage.getItem("echec-sound");
    const soundOn = savedSound ? savedSound === "on" : false;
    setIsSoundOn(soundOn);
    setSoundEnabled(soundOn);

    const savedScope = window.localStorage.getItem(ANALYSIS_SCOPE_KEY);
    setAnalysisScope(savedScope === "all" ? "all" : "player");
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    window.localStorage.setItem("echec-theme", isDark ? "dark" : "light");
  }, [isDark]);

  useEffect(() => {
    setSoundEnabled(isSoundOn);
    window.localStorage.setItem("echec-sound", isSoundOn ? "on" : "off");
  }, [isSoundOn]);

  useEffect(() => {
    window.localStorage.setItem(ANALYSIS_SCOPE_KEY, analysisScope);
  }, [analysisScope]);

  useEffect(() => {
    if (!authUser || hasRestoredGameRef.current) {
      return;
    }

    try {
      const raw = window.localStorage.getItem(ACTIVE_GAME_KEY);
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw) as PersistedGameState;
      if (parsed.userId !== authUser.id) {
        return;
      }

      if (Number.isFinite(parsed.botElo)) {
        setBotElo(normalizePlayableElo(parsed.botElo));
      }

      const replay = new Chess();
      for (const uci of parsed.moves ?? []) {
        const move = parseUci(uci);
        if (!move) {
          continue;
        }
        replay.move(move);
      }

      gameRef.current = replay;
      finalizedRef.current = Boolean(parsed.finalized);

      setAnalysis(Array.isArray(parsed.analysis) ? parsed.analysis : []);
      setAnalysisPly(typeof parsed.analysisPly === "number" ? parsed.analysisPly : null);
      setAnalysisPreviewMode(parsed.analysisPreviewMode === "best" ? "best" : "played");
      setLastReplayMoves(Array.isArray(parsed.lastReplayMoves) ? parsed.lastReplayMoves : []);
      setGameResult(parsed.gameResult ?? null);
      refreshState();
    } catch {
      window.localStorage.removeItem(ACTIVE_GAME_KEY);
    } finally {
      hasRestoredGameRef.current = true;
    }
  }, [authUser, refreshState]);

  useEffect(() => {
    if (!authUser) {
      hasRestoredGameRef.current = false;
    }
  }, [authUser]);

  useEffect(() => {
    if (!profile) {
      return;
    }
    setBotElo(normalizePlayableElo(profile.currentElo));
    setEloInput(String(normalizePlayableElo(profile.currentElo)));
  }, [profile]);

  useEffect(() => {
    if (!authUser || !hasRestoredGameRef.current) {
      return;
    }

    if (!moves.length && !analysis.length && !lastReplayMoves.length) {
      window.localStorage.removeItem(ACTIVE_GAME_KEY);
      return;
    }

    const payload: PersistedGameState = {
      userId: authUser.id,
      botElo,
      moves: moves.map((move) => toUci(move)),
      analysis,
      analysisPly,
      analysisPreviewMode,
      lastReplayMoves,
      gameResult,
      finalized: finalizedRef.current
    };

    window.localStorage.setItem(ACTIVE_GAME_KEY, JSON.stringify(payload));
  }, [analysis, analysisPly, analysisPreviewMode, authUser, botElo, gameResult, lastReplayMoves, moves]);

  const updateBoardSize = useCallback(() => {
    const node = boardStageRef.current;
    if (!node) {
      return;
    }

    const rect = node.getBoundingClientRect();
    const verticalPadding = isFocusMode ? 36 : 116;
    const viewportLimit = window.innerHeight - verticalPadding;
    const widthLimit = rect.width - 50;
    const heightLimit = rect.height > 0 ? rect.height - 8 : viewportLimit;
    const next = Math.floor(Math.min(widthLimit, heightLimit, viewportLimit));

    if (!Number.isFinite(next) || next <= 0) {
      return;
    }

    const minSize = isFocusMode ? 220 : 180;
    const maxSize = isFocusMode ? 1120 : 1040;
    setBoardSize(Math.max(minSize, Math.min(maxSize, next)));
  }, [isFocusMode]);

  useEffect(() => {
    if (activeSection !== "play" || !boardStageRef.current) {
      return;
    }

    let raf1 = 0;
    let raf2 = 0;
    const runMeasure = () => updateBoardSize();

    runMeasure();
    raf1 = window.requestAnimationFrame(runMeasure);
    raf2 = window.requestAnimationFrame(() => window.requestAnimationFrame(runMeasure));
    const timeoutA = window.setTimeout(runMeasure, 120);
    const timeoutB = window.setTimeout(runMeasure, 280);

    const observer = new ResizeObserver(runMeasure);
    observer.observe(boardStageRef.current);

    window.addEventListener("resize", runMeasure);
    window.addEventListener("orientationchange", runMeasure);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", runMeasure);
      window.removeEventListener("orientationchange", runMeasure);
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.clearTimeout(timeoutA);
      window.clearTimeout(timeoutB);
    };
  }, [activeSection, analysisPly, isFocusMode, isReviewMode, isSidebarCollapsed, updateBoardSize]);

  const reviewFen = useMemo(() => {
    if (!reviewGame) {
      return null;
    }
    return buildReviewFen(reviewGame.moves, reviewPly);
  }, [reviewGame, reviewPly]);

  const analysisSource = reviewGame?.analysis ?? analysis;
  const playerSide = useMemo<"w" | "b">(() => (reviewGame?.playerColor === "black" ? "b" : "w"), [reviewGame?.playerColor]);
  const playerAnalysis = useMemo(() => analysisSource.filter((row) => row.side === playerSide), [analysisSource, playerSide]);
  const scopedAnalysis = useMemo(() => (analysisScope === "all" ? analysisSource : playerAnalysis), [analysisScope, analysisSource, playerAnalysis]);
  const analysisPreviewFen = useMemo(() => {
    if (!analysisPly || !analysisSource[analysisPly - 1]) {
      return null;
    }
    const row = analysisSource[analysisPly - 1];
    if (analysisPreviewMode === "played") {
      return row.fenAfter;
    }
    if (!row.bestMoveUci) {
      return row.fenBefore;
    }
    const replay = new Chess(row.fenBefore);
    const parsed = parseUci(row.bestMoveUci);
    if (parsed) {
      replay.move(parsed);
    }
    return replay.fen();
  }, [analysisPly, analysisPreviewMode, analysisSource]);

  const displayFen = analysisPreviewFen ?? reviewFen ?? fen;
  const capturedState = useMemo(() => computeCapturedState(displayFen), [displayFen]);

  const opening = useMemo(() => detectOpening(moves.map((move) => move.san)), [moves]);

  const reviewSanMoves = useMemo(() => deriveSanMoves(reviewGame), [reviewGame]);
  const displaySanMoves = isReviewMode ? reviewSanMoves.slice(0, reviewPly) : moves.map((move) => move.san);

  const analysisSummary = useMemo(() => summarizeAnalysis(scopedAnalysis), [scopedAnalysis]);

  const displayEvalCp = useMemo(() => {
    if (isReviewMode) {
      const row = reviewGame?.analysis[Math.max(0, reviewPly - 1)];
      return row ? Math.round(row.evalWhite) : 0;
    }
    if (analysisPly) {
      const row = analysisSource[analysisPly - 1];
      return row ? Math.round(row.evalWhite) : 0;
    }
    return liveEvalCp;
  }, [analysisPly, analysisSource, liveEvalCp, isReviewMode, reviewGame, reviewPly]);

  const makeMove = useCallback(
    (input: { from: Square; to: Square; promotion?: "q" | "r" | "b" | "n" }, byBot = false): boolean => {
      const game = gameRef.current;
      try {
        const result = game.move(input);
        if (!result) {
          return false;
        }

        const sound = result.captured ? "capture" : game.isCheck() ? "check" : "move";
        playSound(sound);

        setSelectedSquare(null);
        setTargetHints([]);
        setAnalysisPly(null);
        setAnalysisPreviewMode("played");
        refreshState();

        if (game.isGameOver()) {
          playSound("end");
        }
        if (!byBot) {
          setError(null);
        }
        return true;
      } catch {
        return false;
      }
    },
    [refreshState]
  );

  const handleSquareSelection = useCallback(
    (square: string) => {
      if (!authUser || botThinking || isReplaying || gameRef.current.turn() !== "w" || isReviewMode || analysisPly) {
        return;
      }

      const sq = square as Square;
      const game = gameRef.current;

      const directTarget = targetHints.find((hint) => hint.to === sq);
      if (selectedSquare && directTarget) {
        const selectedPiece = game.get(selectedSquare);
        const isPromotion = selectedPiece?.type === "p" && selectedSquare[1] === "7" && sq[1] === "8";

        if (isPromotion) {
          setPromotion({ from: selectedSquare, to: sq, color: "w" });
        } else {
          makeMove({ from: selectedSquare, to: sq });
        }
        return;
      }

      if (selectedSquare === sq) {
        setSelectedSquare(null);
        setTargetHints([]);
        return;
      }

      const piece = game.get(sq);
      if (!piece || piece.color !== "w") {
        setSelectedSquare(null);
        setTargetHints([]);
        return;
      }

      const legal = game.moves({ square: sq, verbose: true });
      setSelectedSquare(sq);
      setTargetHints(
        legal.map((move) => ({
          to: move.to,
          capture: Boolean(move.captured) || move.flags.includes("e") || move.flags.includes("c")
        }))
      );
    },
    [analysisPly, authUser, botThinking, isReplaying, isReviewMode, makeMove, selectedSquare, targetHints]
  );

  const handlePlayerDrop = useCallback(
    (sourceSquare: string, targetSquare: string, piece: string) => {
      if (!authUser || botThinking || isReplaying || gameRef.current.turn() !== "w" || isReviewMode || analysisPly) {
        return false;
      }

      const from = sourceSquare as Square;
      const to = targetSquare as Square;
      const isPromotion = piece === "wP" && from[1] === "7" && to[1] === "8";

      if (isPromotion) {
        setPromotion({ from, to, color: "w" });
        return false;
      }

      return makeMove({ from, to });
    },
    [analysisPly, authUser, botThinking, isReplaying, isReviewMode, makeMove]
  );

  const saveFinishedGame = useCallback(
    async (analysisRows: MoveAnalysis[]) => {
      const game = gameRef.current;
      const result = getGameResultFromWhitePerspective(game);
      const payload = {
        result,
        botElo,
        playerColor: "white",
        opening,
        pgn: game.pgn(),
        moves: moves.map((move) => toUci(move)),
        analysis: analysisRows
      };

      const response = await fetchJson<{ profile: ProfileResponse }>("/api/games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      setProfile(response.profile);
      await loadHistory();
    },
    [botElo, loadHistory, moves, opening]
  );

  const runPostGameAnalysis = useCallback(async () => {
    if (finalizedRef.current || !authUser) {
      return;
    }
    finalizedRef.current = true;

    const currentMoves = gameRef.current.history({ verbose: true });
    setLastReplayMoves(currentMoves.map((move) => toUci(move)));

    const result = getGameResultFromWhitePerspective(gameRef.current);
    setGameResult(result);
    setShowEndFx(true);

    if (!currentMoves.length) {
      await delay(1800);
      setShowEndFx(false);
      setShowInsights(true);
      return;
    }

    try {
      setAnalysisProgress({ done: 0, total: currentMoves.length });

      const analysisPromise = analyzeGame({
        moves: currentMoves,
        depth: 8,
        movetime: 70,
        onProgress: (done, total) => setAnalysisProgress({ done, total })
      }).then(async (rows) => {
        setAnalysis(rows);
        await saveFinishedGame(rows);
      });

      await Promise.all([analysisPromise, delay(1800)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analyse post-partie indisponible.");
    } finally {
      setAnalysisProgress(null);
      setShowEndFx(false);
      setShowInsights(true);
      setInsightsView("summary");
      setActiveSection("analysis");
    }
  }, [authUser, saveFinishedGame]);

  useEffect(() => {
    if (gameRef.current.isGameOver() && !isReviewMode) {
      void runPostGameAnalysis();
    }
  }, [fen, isReviewMode, runPostGameAnalysis]);

  // Keep the advantage bar reactive without slowing down the bot turn.
  useEffect(() => {
    if (!authUser || isReviewMode || analysisPly) {
      return;
    }
    if (botThinking || isReplaying || gameRef.current.turn() !== "w") {
      return;
    }

    let cancelled = false;
    void stockfishClient
      .analyzePosition({
        fen: gameRef.current.fen(),
        depth: 8,
        movetime: 90,
        skillLevel: 20,
        multipv: 1
      })
      .then((result) => {
        if (cancelled) {
          return;
        }
        setLiveEvalCp(result.scoreCp);
      })
      .catch(() => {
        // Non-blocking on UI.
      });

    return () => {
      cancelled = true;
    };
  }, [analysisPly, authUser, botThinking, fen, isReplaying, isReviewMode]);

  useEffect(() => {
    const game = gameRef.current;
    if (!authUser || analysisPly || isReplaying || game.isGameOver() || game.turn() !== "b" || isReviewMode) {
      return;
    }

    let cancelled = false;
    botTurnIdRef.current += 1;
    const currentTurnId = botTurnIdRef.current;
    const config = getBotConfig(botElo);

    const playBotMove = async () => {
      try {
        const startedAt = performance.now();
        setBotThinking(true);

        if (ENGINE_DEBUG) {
          console.info("[BOT] start", {
            turnId: currentTurnId,
            fen: game.fen(),
            botElo,
            config
          });
        }

        const analysisPromise = stockfishClient.analyzePosition({
          fen: game.fen(),
          depth: config.depth,
          movetime: config.movetime,
          skillLevel: config.skillLevel,
          elo: botElo
        });
        const safeAnalysisPromise = analysisPromise.catch(() => null);

        const timeoutMs = Math.max(180, config.movetime + 180);
        const best = await Promise.race([
          safeAnalysisPromise,
          new Promise<null>((resolve) => {
            setTimeout(() => resolve(null), timeoutMs);
          })
        ]);

        if (cancelled || gameRef.current.turn() !== "b" || currentTurnId !== botTurnIdRef.current) {
          return;
        }

        const legalMoves = gameRef.current.moves({ verbose: true });
        const fallback = legalMoves[Math.floor(Math.random() * legalMoves.length)] ?? legalMoves[0];
        const fallbackPromotion =
          fallback?.promotion && ["q", "r", "b", "n"].includes(fallback.promotion)
            ? (fallback.promotion as "q" | "r" | "b" | "n")
            : undefined;

        const bestMove = best?.bestMove ?? "";

        if (!best) {
          stockfishClient.stopCurrentSearch();
          if (ENGINE_DEBUG) {
            console.warn("[BOT] timeout fallback", { turnId: currentTurnId, timeoutMs });
          }
        }

        const moveInput =
          bestMove.length >= 4
            ? {
                from: bestMove.slice(0, 2) as Square,
                to: bestMove.slice(2, 4) as Square,
                promotion: (bestMove[4] as "q" | "r" | "b" | "n" | undefined) ?? undefined
              }
            : fallback
              ? { from: fallback.from, to: fallback.to, promotion: fallbackPromotion }
              : null;

        if (moveInput) {
          makeMove(moveInput, true);
          if (ENGINE_DEBUG) {
            console.info("[BOT] played", {
              turnId: currentTurnId,
              move: `${moveInput.from}${moveInput.to}${moveInput.promotion ?? ""}`,
              source: best ? "stockfish" : "fallback",
              durationMs: Math.round(performance.now() - startedAt)
            });
          }
        }
      } catch (err) {
        const fallback = gameRef.current.moves({ verbose: true })[0];
        const fallbackPromotion =
          fallback?.promotion && ["q", "r", "b", "n"].includes(fallback.promotion)
            ? (fallback.promotion as "q" | "r" | "b" | "n")
            : undefined;

        if (fallback && gameRef.current.turn() === "b") {
          makeMove({ from: fallback.from, to: fallback.to, promotion: fallbackPromotion }, true);
        } else {
          setError(err instanceof Error ? err.message : "Erreur IA.");
        }
      } finally {
        if (isMountedRef.current) {
          setBotThinking(false);
        }
      }
    };

    void playBotMove();

    return () => {
      cancelled = true;
    };
  }, [analysisPly, authUser, botElo, fen, isReplaying, isReviewMode, makeMove]);

  const handlePromotion = useCallback(
    (piece: "q" | "r" | "b" | "n") => {
      if (!promotion) {
        return;
      }
      makeMove({ from: promotion.from, to: promotion.to, promotion: piece });
      setPromotion(null);
    },
    [makeMove, promotion]
  );

  const resetBoardState = useCallback(() => {
    gameRef.current = new Chess();
    finalizedRef.current = false;
    setAnalysis([]);
    setAnalysisProgress(null);
    setAnalysisPly(null);
    setAnalysisPreviewMode("played");
    setPromotion(null);
    setSelectedSquare(null);
    setTargetHints([]);
    setIsReplaying(false);
    setShowInsights(false);
    setShowEndFx(false);
    setGameResult(null);
    setReviewGame(null);
    setReviewPly(0);
    setBestMoveCoach(null);
    setActiveSection("play");
    refreshState();
  }, [refreshState]);

  const handleNewGame = useCallback(() => {
    resetBoardState();
    playSound("start");
  }, [resetBoardState]);

  const handleRestartCurrentGame = useCallback(() => {
    resetBoardState();
    playSound("start");
  }, [resetBoardState]);

  const handleCancelCurrentGame = useCallback(() => {
    resetBoardState();
    setLastReplayMoves([]);
    setError(null);
    window.localStorage.removeItem(ACTIVE_GAME_KEY);
  }, [resetBoardState]);

  const handleReplay = useCallback(async () => {
    if (botThinking) {
      return;
    }

    if (reviewGame) {
      setIsReplaying(true);
      setReviewPly(0);
      setAnalysisPly(null);
      setAnalysisPreviewMode("played");
      for (let i = 1; i <= reviewGame.moves.length; i += 1) {
        setReviewPly(i);
        setAnalysisPly(i);
        await delay(220);
      }
      setIsReplaying(false);
      return;
    }

    if (!lastReplayMoves.length) {
      return;
    }

    setIsReplaying(true);
    gameRef.current = new Chess();
    refreshState();

    for (let i = 0; i < lastReplayMoves.length; i += 1) {
      const parsed = parseUci(lastReplayMoves[i]);
      if (parsed) {
        gameRef.current.move(parsed);
      }
      refreshState();
      await delay(230);
    }

    setIsReplaying(false);
  }, [botThinking, lastReplayMoves, refreshState, reviewGame]);

  const handleSetInitialElo = useCallback(async () => {
    const value = Number(eloInput);
    if (!Number.isFinite(value)) {
      setError("Veuillez entrer un ELO valide.");
      return;
    }

    try {
      const normalized = normalizePlayableElo(value);
      const response = await fetchJson<ProfileResponse>("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ initialElo: normalized, currentElo: normalized })
      });
      setProfile(response);
      setEloInput(String(response.currentElo));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de mettre a jour l'ELO.");
    }
  }, [eloInput]);

  const handleOpenAnalysis = useCallback(() => {
    if (!scopedAnalysis.length && !analysisProgress) {
      setError("Analyse complete disponible apres la fin de partie.");
      return;
    }
    setShowInsights(true);
    setInsightsView("full");
  }, [analysisProgress, scopedAnalysis.length]);

  const handleOpenReviewGame = useCallback((game: StoredGame) => {
    setReviewGame(game);
    setReviewPly(game.moves.length);
    setAnalysisPly(game.moves.length);
    setAnalysisPreviewMode("played");
    setActiveSection("analysis");
    setError(null);
  }, []);

  const handleCloseReview = useCallback(() => {
    setReviewGame(null);
    setReviewPly(0);
    setAnalysisPly(null);
    setAnalysisPreviewMode("played");
    setActiveSection("play");
  }, []);

  const handleReviewPrevious = useCallback(() => {
    if (reviewGame) {
      setReviewPly((value) => {
        const next = Math.max(0, value - 1);
        setAnalysisPly(next > 0 ? next : null);
        setAnalysisPreviewMode("played");
        return next;
      });
      return;
    }

    if (scopedAnalysis.length) {
      const current = analysisPly ?? scopedAnalysis[scopedAnalysis.length - 1].ply;
      const currentIndex = scopedAnalysis.findIndex((row) => row.ply >= current);
      const safeIndex = currentIndex >= 0 ? currentIndex : scopedAnalysis.length - 1;
      const previousIndex = Math.max(0, safeIndex - 1);
      setAnalysisPreviewMode("played");
      setAnalysisPly(scopedAnalysis[previousIndex]?.ply ?? null);
    }
  }, [analysisPly, reviewGame, scopedAnalysis]);

  const handleReviewNext = useCallback(() => {
    if (reviewGame) {
      setReviewPly((value) => {
        const next = Math.min(reviewGame.moves.length, value + 1);
        setAnalysisPly(next > 0 ? next : null);
        setAnalysisPreviewMode("played");
        return next;
      });
      return;
    }

    if (scopedAnalysis.length) {
      const current = analysisPly ?? scopedAnalysis[0].ply;
      const currentIndex = scopedAnalysis.findIndex((row) => row.ply >= current);
      const safeIndex = currentIndex >= 0 ? currentIndex : 0;
      const nextIndex = Math.min(scopedAnalysis.length - 1, safeIndex + 1);
      setAnalysisPreviewMode("played");
      setAnalysisPly(scopedAnalysis[nextIndex]?.ply ?? null);
    }
  }, [analysisPly, reviewGame, scopedAnalysis]);

  const handleResetHistory = useCallback(async () => {
    setIsResettingHistory(true);
    try {
      await fetchJson<{ ok: true; deleted: number }>("/api/games", { method: "DELETE" });
      setHistory([]);
      setReviewGame(null);
      setReviewPly(0);
      setAnalysisPly(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de reinitialiser l'historique.");
    } finally {
      setIsResettingHistory(false);
    }
  }, []);

  const handleAuthSubmit = useCallback(async () => {
    try {
      const endpoint = authMode === "register" ? "/api/auth/register" : "/api/auth/login";
      const payload =
        authMode === "register"
          ? {
              username: authForm.username,
              email: authForm.email,
              password: authForm.password
            }
          : {
              email: authForm.email,
              password: authForm.password
            };

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const body = (await response.json()) as { message?: string; user?: AuthUser };
      if (!response.ok || !body.user) {
        throw new Error(body.message ?? "Erreur d'authentification.");
      }

      setAuthUser(body.user);
      setAuthForm({ username: "", email: "", password: "" });
      await reloadPlayerData();
      setError(null);
      setActiveSection("play");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de s'authentifier.");
    }
  }, [authForm.email, authForm.password, authForm.username, authMode, reloadPlayerData]);

  const handleLogout = useCallback(async () => {
    try {
      await fetchJson<{ ok: true }>("/api/auth/logout", { method: "POST" });
      setAuthUser(null);
      setProfile(null);
      setHistory([]);
      resetBoardState();
      window.localStorage.removeItem(ACTIVE_GAME_KEY);
      setActiveSection("settings");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de se deconnecter.");
    }
  }, [resetBoardState]);

  const squareStyles = useMemo(() => {
    const styles: Record<string, CSSProperties> = {};

    if (analysisPly && analysisSource[analysisPly - 1]) {
      const row = analysisSource[analysisPly - 1];
      const highlightedMove = analysisPreviewMode === "best" ? row.bestMoveUci : row.moveUci;
      const move = parseUci(highlightedMove);
      if (move) {
        const color = analysisPreviewMode === "best" ? "rgba(34, 197, 94, 0.30)" : "rgba(56, 189, 248, 0.28)";
        styles[move.from] = { background: color };
        styles[move.to] = { background: color };
      }
      return styles;
    }

    if (isReviewMode) {
      const uci = reviewGame?.moves[reviewPly - 1];
      const parsed = uci ? parseUci(uci) : null;
      if (parsed) {
        styles[parsed.from] = { background: "rgba(245, 158, 11, 0.30)" };
        styles[parsed.to] = { background: "rgba(245, 158, 11, 0.30)" };
      }
      return styles;
    }

    if (selectedSquare) {
      styles[selectedSquare] = { background: "rgba(34,197,94,0.24)" };
    }

    targetHints.forEach((hint) => {
      if (hint.capture) {
        styles[hint.to] = {
          background:
            "radial-gradient(circle at center, rgba(0,0,0,0.75) 0% 21%, rgba(239,68,68,0.62) 22% 35%, rgba(239,68,68,0) 36%)"
        };
      } else {
        styles[hint.to] = {
          background: "radial-gradient(circle at center, rgba(8,8,8,0.75) 0% 13%, rgba(8,8,8,0) 14%)"
        };
      }
    });

    const lastMove = moves[moves.length - 1];
    if (lastMove && !targetHints.length) {
      styles[lastMove.from] = { background: "rgba(245, 158, 11, 0.30)" };
      styles[lastMove.to] = { background: "rgba(245, 158, 11, 0.30)" };
    }

    return styles;
  }, [analysisPly, analysisPreviewMode, analysisSource, isReviewMode, moves, reviewGame, reviewPly, selectedSquare, targetHints]);

  const totalGames = history.length;
  const wins = history.filter((game) => game.result === "win").length;
  const losses = history.filter((game) => game.result === "loss").length;
  const draws = history.filter((game) => game.result === "draw").length;

  const selectedTimelinePly = useMemo(() => {
    const fallback = scopedAnalysis[0]?.ply ?? 1;
    const current = isReviewMode ? Math.max(reviewPly, 1) : Math.max(analysisPly ?? moves.length, 1);
    if (scopedAnalysis.some((row) => row.ply === current)) {
      return current;
    }
    const previous = [...scopedAnalysis].reverse().find((row) => row.ply <= current);
    return previous?.ply ?? fallback;
  }, [analysisPly, isReviewMode, moves.length, reviewPly, scopedAnalysis]);
  const isPlaySection = activeSection === "play";
  const hasOngoingGame = moves.length > 0 && !gameRef.current.isGameOver() && !isReviewMode;

  useEffect(() => {
    if (activeSection !== "play" && isFocusMode) {
      setIsFocusMode(false);
    }
  }, [activeSection, isFocusMode]);

  useEffect(() => {
    if (!bestMoveCoach) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setBestMoveCoach(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [bestMoveCoach]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
        return;
      }
      if (!isReviewMode && !analysisPly) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }

      event.preventDefault();
      if (event.key === "ArrowLeft") {
        handleReviewPrevious();
      } else {
        handleReviewNext();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [analysisPly, handleReviewNext, handleReviewPrevious, isReviewMode]);

  const handleTimelineSelect = useCallback(
    (ply: number) => {
      if (!analysisSource[ply - 1]) {
        return;
      }
      if (reviewGame) {
        setReviewPly(ply);
      }
      setAnalysisPly(ply);
      setAnalysisPreviewMode("played");
      setBestMoveCoach(null);
      setActiveSection("play");
    },
    [analysisSource, reviewGame]
  );

  const handleShowBestMove = useCallback(
    (ply: number) => {
      const row = analysisSource[ply - 1];
      if (!row) {
        return;
      }
      if (reviewGame) {
        setReviewPly(ply);
      }
      setAnalysisPly(ply);
      setAnalysisPreviewMode("best");
      setActiveSection("play");
      setBestMoveCoach({
        ply,
        bestMove: formatBestMoveUci(row.bestMoveUci),
        reason: explainBestMoveChoice(row)
      });
    },
    [analysisSource, reviewGame]
  );

  if (authLoading) {
    return (
      <main className="premium-layout premium-layout-loading">
        <section className="center-column panel">
          <div className="auth-card">
            <h2>Chargement</h2>
            <p>Connexion en cours...</p>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main
      className={clsx(
        "premium-layout",
        isFocusMode && "premium-layout-focus",
        isSidebarCollapsed && "premium-layout-sidebar-collapsed"
      )}
    >
      {!isFocusMode && (
        <LeftSidebar
          active={activeSection}
          collapsed={isSidebarCollapsed}
          showGameActions={hasOngoingGame}
          onSelect={setActiveSection}
          onToggleCollapse={() => setIsSidebarCollapsed((value) => !value)}
          onRestartGame={handleRestartCurrentGame}
          onCancelGame={handleCancelCurrentGame}
        />
      )}

      <section className={clsx("center-column panel", isFocusMode && "center-column-focus")}>
        {!authUser ? (
          <div className="auth-card">
            <h2>{authMode === "login" ? "Connexion" : "Creation de compte"}</h2>
            <p>Connectez-vous pour sauvegarder parties, ELO et analyses.</p>
            {authMode === "register" && (
              <input
                className="auth-input"
                placeholder="Pseudo"
                value={authForm.username}
                onChange={(event) => setAuthForm((state) => ({ ...state, username: event.target.value }))}
              />
            )}
            <input
              className="auth-input"
              placeholder="Email"
              value={authForm.email}
              onChange={(event) => setAuthForm((state) => ({ ...state, email: event.target.value }))}
            />
            <input
              className="auth-input"
              placeholder="Mot de passe"
              type="password"
              value={authForm.password}
              onChange={(event) => setAuthForm((state) => ({ ...state, password: event.target.value }))}
            />
            <div className="auth-actions">
              <button type="button" className="action-btn rounded-xl px-3 py-2 text-sm font-semibold text-white" onClick={handleAuthSubmit}>
                {authMode === "login" ? "Se connecter" : "Creer le compte"}
              </button>
              <button
                type="button"
                className="ghost-btn rounded-xl px-3 py-2 text-sm"
                onClick={() => setAuthMode((mode) => (mode === "login" ? "register" : "login"))}
              >
                {authMode === "login" ? "Creer un compte" : "J'ai deja un compte"}
              </button>
            </div>
          </div>
        ) : (
          <>
            {isPlaySection ? (
              <>
                <div className={clsx("play-layout", (isReviewMode || Boolean(analysisPly)) && "play-layout-review")}>
                  <div className="board-zone board-zone-play">
                    <CapturedPieces title="Captures noires" pieces={capturedState.byBlack} score={capturedState.blackAdvantage} capturedColor="w" />
                    <div className="board-stage" ref={boardStageRef}>
                      <div
                        className="board-shell"
                        style={{ width: boardSize, height: boardSize }}
                        onDoubleClick={(event) => {
                          const target = event.target as HTMLElement;
                          if (target.tagName.toLowerCase() === "img") {
                            return;
                          }
                          setIsFocusMode((value) => !value);
                        }}
                      >
                        <Chessboard
                          id="main-board"
                          position={displayFen}
                          boardWidth={boardSize}
                          onPieceDrop={handlePlayerDrop}
                          onSquareClick={isReviewMode || Boolean(analysisPly) ? undefined : handleSquareSelection}
                          boardOrientation="white"
                          customSquareStyles={squareStyles}
                          animationDuration={210}
                          arePiecesDraggable={!isReviewMode && !analysisPly && !botThinking && !gameRef.current.isGameOver() && !isReplaying}
                        />
                      </div>
                      <AdvantageBar evalCp={displayEvalCp} />
                    </div>
                    <CapturedPieces title="Captures blanches" pieces={capturedState.byWhite} score={capturedState.whiteAdvantage} capturedColor="b" />
                  </div>

                  {(isReviewMode || Boolean(analysisPly)) && (
                    <aside className="play-review panel">
                      <div className="history-head">
                        <h4>Review</h4>
                        <div className="footer-actions review-nav-actions">
                          <button type="button" onClick={handleReviewPrevious} className="ghost-btn rounded-xl px-3 py-2 text-sm review-nav-btn">
                            Precedent
                          </button>
                          <button type="button" onClick={handleReviewNext} className="ghost-btn rounded-xl px-3 py-2 text-sm review-nav-btn">
                            Suivant
                          </button>
                        </div>
                      </div>

                      <ReviewTimeline
                        analysis={scopedAnalysis}
                        selectedPly={selectedTimelinePly}
                        onSelectPly={handleTimelineSelect}
                        onShowBestMove={handleShowBestMove}
                      />
                    </aside>
                  )}
                </div>
              </>
            ) : (
              <div className={clsx("section-stack", activeSection === "games" && "section-stack-games", activeSection === "settings" && "section-stack-settings")}>
                {activeSection === "analysis" && (
                  <>
                    <div className="history-card">
                      <div className="history-head">
                        <h4>Analyse</h4>
                        <div className="footer-actions">
                          {analysisProgress && (
                            <span className="right-progress">
                              Analyse: {analysisProgress.done}/{analysisProgress.total}
                            </span>
                          )}
                          <button
                            type="button"
                            className="ghost-btn rounded-xl px-3 py-2 text-sm"
                            onClick={() => setAnalysisScope((value) => (value === "player" ? "all" : "player"))}
                          >
                            {analysisScope === "player" ? "Voir tous les coups" : "Voir mes coups"}
                          </button>
                        </div>
                      </div>
                      <EvaluationChart analysis={scopedAnalysis} />
                      <ReviewTimeline
                        analysis={scopedAnalysis}
                        selectedPly={selectedTimelinePly}
                        onSelectPly={handleTimelineSelect}
                        onShowBestMove={handleShowBestMove}
                      />
                    </div>

                    <div className="history-card">
                      <div className="history-head">
                        <h4>Navigation review</h4>
                      </div>
                      <div className="footer-actions review-nav-actions">
                        <button type="button" onClick={handleReviewPrevious} className="ghost-btn rounded-xl px-3 py-2 text-sm review-nav-btn">
                          Coup precedent
                        </button>
                        <button type="button" onClick={handleReviewNext} className="ghost-btn rounded-xl px-3 py-2 text-sm review-nav-btn">
                          Coup suivant
                        </button>
                        <button type="button" onClick={handleReplay} className="ghost-btn rounded-xl px-3 py-2 text-sm review-nav-btn">
                          Rejouer
                        </button>
                        {isReviewMode && (
                          <button type="button" onClick={handleCloseReview} className="ghost-btn rounded-xl px-3 py-2 text-sm review-nav-btn">
                            Quitter review
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="move-table">
                      <h4>Coups</h4>
                      <div className="move-grid">
                        {Array.from({ length: Math.ceil(displaySanMoves.length / 2) }).map((_, index) => {
                          const whiteMove = displaySanMoves[index * 2];
                          const blackMove = displaySanMoves[index * 2 + 1];
                          return (
                            <div key={`move-row-${index}`} className="move-row">
                              <span className="move-num">{index + 1}.</span>
                              <span>{whiteMove ?? "-"}</span>
                              <span>{blackMove ?? "-"}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}

                {activeSection === "games" && (
                  <div className="history-card history-card-page">
                    <div className="history-head">
                      <h4>Historique des parties</h4>
                      <button type="button" className="ghost-btn rounded-xl px-2 py-1 text-xs" onClick={handleResetHistory} disabled={isResettingHistory}>
                        {isResettingHistory ? "Reset..." : "Reset"}
                      </button>
                    </div>
                    <div className="history-list history-list-page">
                      {history.map((entry) => (
                        <button key={entry.id} type="button" className="history-item history-item-page" onClick={() => handleOpenReviewGame(entry)}>
                          <div className="history-item-head">
                            <span
                              className={clsx(
                                "history-result",
                                entry.result === "win" && "history-result-win",
                                entry.result === "loss" && "history-result-loss",
                                entry.result === "draw" && "history-result-draw"
                              )}
                            >
                              {entry.result === "win" ? "Victoire" : entry.result === "loss" ? "Defaite" : "Nul"}
                            </span>
                            <span>vs bot {entry.botElo}</span>
                          </div>
                          <div className="history-meta">{entry.opening || "Ouverture non reconnue"}</div>
                          <div className="history-meta">{new Date(entry.createdAt).toLocaleString("fr-FR")}</div>
                        </button>
                      ))}
                      {!history.length && <div className="history-empty">Aucune partie pour le moment.</div>}
                    </div>
                  </div>
                )}

                {activeSection === "stats" && (
                  <div className="stats-card">
                    <h4>Statistiques</h4>
                    <div className="stats-grid">
                      <div className="stat-card">
                        <span>Total</span>
                        <strong>{totalGames}</strong>
                      </div>
                      <div className="stat-card">
                        <span>Victoires</span>
                        <strong>{wins}</strong>
                      </div>
                      <div className="stat-card">
                        <span>Defaites</span>
                        <strong>{losses}</strong>
                      </div>
                      <div className="stat-card">
                        <span>Nuls</span>
                        <strong>{draws}</strong>
                      </div>
                    </div>
                  </div>
                )}

                {activeSection === "settings" && (
                  <>
                    <div className="settings-card settings-card-hero">
                      <h4>Parametres de jeu</h4>
                      <p className="settings-lead">Le bot suit automatiquement ton ELO pour garder un niveau adapte a ta progression.</p>
                      <div className="settings-metrics">
                        <article className="settings-metric-card">
                          <span className="settings-metric-label">ELO joueur</span>
                          <strong className="settings-metric-value">{profile?.currentElo ?? "..."}</strong>
                        </article>
                        <article className="settings-metric-card">
                          <span className="settings-metric-label">ELO bot (auto)</span>
                          <strong className="settings-metric-value">{botElo}</strong>
                        </article>
                      </div>

                      <div className="settings-grid">
                        <label className="settings-input-wrap" htmlFor="initial-elo-input">
                          <span>ELO de depart</span>
                          <input
                            id="initial-elo-input"
                            type="number"
                            min={600}
                            max={2800}
                            step={1}
                            className="settings-input"
                            value={eloInput}
                            onChange={(event) => setEloInput(event.target.value)}
                          />
                        </label>

                        <div className="settings-action-grid">
                          <button type="button" className="settings-action-btn settings-action-primary" onClick={handleSetInitialElo}>
                            Appliquer ELO
                          </button>
                          <button type="button" className="settings-action-btn" onClick={handleNewGame}>
                            Restart
                          </button>
                          <button type="button" className="settings-action-btn" onClick={handleOpenAnalysis}>
                            Analyse
                          </button>
                          <button
                            type="button"
                            className="settings-action-btn"
                            onClick={() => setAnalysisScope((value) => (value === "player" ? "all" : "player"))}
                          >
                            Analyse: {analysisScope === "player" ? "Mes coups" : "Tous les coups"}
                          </button>
                          <button type="button" className="settings-action-btn" onClick={() => setIsSoundOn((value) => !value)}>
                            {isSoundOn ? "Son: ON" : "Son: OFF"}
                          </button>
                          <button type="button" className="settings-action-btn" onClick={() => setIsDark((value) => !value)}>
                            {isDark ? "Mode clair" : "Mode sombre"}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="settings-card">
                      <h4>Compte</h4>
                      {authUser ? (
                        <div className="settings-grid">
                          <div className="settings-row">Pseudo: {authUser.username}</div>
                          <div className="settings-row">Email: {authUser.email}</div>
                          <button type="button" className="ghost-btn rounded-xl px-3 py-2 text-sm" onClick={handleLogout}>
                            Deconnexion
                          </button>
                        </div>
                      ) : (
                        <div className="settings-grid">
                          <div className="settings-row">Connectez-vous via le formulaire central.</div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}

        {error && <div className="error-banner">{error}</div>}
      </section>

      {authUser && isPlaySection && (
        <button
          type="button"
          className="ghost-btn fullscreen-global-btn"
          onClick={() => setIsFocusMode((value) => !value)}
          aria-label={isFocusMode ? "Quitter le plein ecran" : "Passer en plein ecran"}
        >
          <svg viewBox="0 0 24 24" className="menu-icon-svg" aria-hidden>
            <path fill="currentColor" d="M7 14H5v5h5v-2H7v-3zm12 3h-3v2h5v-5h-2v3zM7 7h3V5H5v5h2V7zm12 3h2V5h-5v2h3v3z" />
          </svg>
        </button>
      )}

      <GameEndEffects visible={showEndFx} result={gameResult} />

      {bestMoveCoach && (
        <div className="coach-popup-backdrop" onClick={() => setBestMoveCoach(null)} role="presentation">
          <div className="coach-popup panel" role="dialog" aria-modal="true" aria-label="Explication du meilleur coup" onClick={(event) => event.stopPropagation()}>
            <div className="coach-popup-head">
              <h3>Pourquoi ce meilleur coup ?</h3>
              <button type="button" className="ghost-btn rounded-lg px-2 py-1 text-xs" onClick={() => setBestMoveCoach(null)}>
                Fermer
              </button>
            </div>
            <div className="coach-popup-body">
              <p className="coach-popup-best">
                Coup #{bestMoveCoach.ply}: <strong>{bestMoveCoach.bestMove}</strong>
              </p>
              <p className="coach-popup-reason">{bestMoveCoach.reason}</p>
            </div>
          </div>
        </div>
      )}

      <PostGameInsightsModal
        open={showInsights}
        result={gameResult}
        analysis={scopedAnalysis}
        analysisProgress={analysisProgress}
        summary={analysisSummary}
        view={insightsView}
        onViewChange={setInsightsView}
        onClose={() => setShowInsights(false)}
        onReplay={handleReplay}
        onNewGame={handleNewGame}
      />

      <PromotionDialog open={Boolean(promotion)} color={promotion?.color ?? "w"} onSelect={handlePromotion} onClose={() => setPromotion(null)} />
    </main>
  );
}

