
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
import { analyzeGame, summarizeAnalysis } from "@/lib/chess/analysis";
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
  const clamped = Math.max(600, Math.min(2800, elo));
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

function getStatus(game: Chess, botThinking: boolean): string {
  if (game.isCheckmate()) {
    return `Echec et mat. ${game.turn() === "w" ? "Noir" : "Blanc"} gagne.`;
  }
  if (game.isStalemate()) {
    return "Pat.";
  }
  if (game.isThreefoldRepetition()) {
    return "Nulle par repetition.";
  }
  if (game.isInsufficientMaterial()) {
    return "Nulle (materiel insuffisant).";
  }
  if (game.isDraw()) {
    return "Nulle.";
  }
  if (botThinking && game.turn() === "b") {
    return "Le bot reflechit...";
  }
  if (game.isCheck()) {
    return `Echec sur ${game.turn() === "w" ? "blanc" : "noir"}.`;
  }
  return `Au trait: ${game.turn() === "w" ? "blanc" : "noir"}.`;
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

export function ChessApp() {
  const gameRef = useRef(new Chess());
  const finalizedRef = useRef(false);
  const isMountedRef = useRef(true);
  const botTurnIdRef = useRef(0);
  const boardStageRef = useRef<HTMLDivElement | null>(null);

  const [fen, setFen] = useState(gameRef.current.fen());
  const [moves, setMoves] = useState<Move[]>([]);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [targetHints, setTargetHints] = useState<TargetHint[]>([]);
  const [promotion, setPromotion] = useState<PromotionChoice | null>(null);

  const [botElo, setBotElo] = useState(Number.isFinite(DEFAULT_BOT_ELO) ? DEFAULT_BOT_ELO : 600);
  const [botThinking, setBotThinking] = useState(false);
  const [isReplaying, setIsReplaying] = useState(false);
  const [lastReplayMoves, setLastReplayMoves] = useState<string[]>([]);

  const [analysis, setAnalysis] = useState<MoveAnalysis[]>([]);
  const [analysisProgress, setAnalysisProgress] = useState<{ done: number; total: number } | null>(null);
  const [analysisPly, setAnalysisPly] = useState<number | null>(null);
  const [liveEvalCp, setLiveEvalCp] = useState(0);

  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [history, setHistory] = useState<StoredGame[]>([]);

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
    if (!boardStageRef.current) {
      return;
    }

    const node = boardStageRef.current;
    const updateBoardSize = () => {
      const rect = node.getBoundingClientRect();
      const next = Math.floor(Math.min(rect.width, rect.height));
      if (!Number.isFinite(next) || next <= 0) {
        return;
      }
      const minSize = isFocusMode ? 420 : 340;
      const maxSize = isFocusMode ? 1120 : 980;
      setBoardSize(Math.max(minSize, Math.min(maxSize, next)));
    };

    updateBoardSize();
    const observer = new ResizeObserver(updateBoardSize);
    observer.observe(node);
    window.addEventListener("resize", updateBoardSize);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateBoardSize);
    };
  }, [isFocusMode]);

  const reviewFen = useMemo(() => {
    if (!reviewGame) {
      return null;
    }
    return buildReviewFen(reviewGame.moves, reviewPly);
  }, [reviewGame, reviewPly]);

  const analysisSource = reviewGame?.analysis ?? analysis;
  const analysisPreviewFen = useMemo(() => {
    if (reviewGame || !analysisPly || !analysisSource[analysisPly - 1]) {
      return null;
    }
    return analysisSource[analysisPly - 1].fenAfter;
  }, [analysisPly, analysisSource, reviewGame]);

  const displayFen = reviewFen ?? analysisPreviewFen ?? fen;
  const capturedState = useMemo(() => computeCapturedState(displayFen), [displayFen]);

  const opening = useMemo(() => detectOpening(moves.map((move) => move.san)), [moves]);
  const liveStatus = getStatus(gameRef.current, botThinking);
  const status = isReviewMode
    ? `Mode review - coup ${reviewPly}/${reviewGame?.moves.length ?? 0}`
    : analysisPly
      ? `Analyse - coup ${analysisPly}/${analysisSource.length}`
      : liveStatus;

  const reviewSanMoves = useMemo(() => deriveSanMoves(reviewGame), [reviewGame]);
  const displaySanMoves = isReviewMode ? reviewSanMoves.slice(0, reviewPly) : moves.map((move) => move.san);

  const analysisSummary = useMemo(() => summarizeAnalysis(analysisSource), [analysisSource]);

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

  const handleNewGame = useCallback(() => {
    gameRef.current = new Chess();
    finalizedRef.current = false;
    setAnalysis([]);
    setAnalysisProgress(null);
    setAnalysisPly(null);
    setPromotion(null);
    setSelectedSquare(null);
    setTargetHints([]);
    setIsReplaying(false);
    setShowInsights(false);
    setShowEndFx(false);
    setGameResult(null);
    setReviewGame(null);
    setReviewPly(0);
    setActiveSection("play");
    playSound("start");
    refreshState();
  }, [refreshState]);

  const handleReplay = useCallback(async () => {
    if (botThinking) {
      return;
    }

    if (reviewGame) {
      setIsReplaying(true);
      setReviewPly(0);
      for (let i = 1; i <= reviewGame.moves.length; i += 1) {
        setReviewPly(i);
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
    const proposed = window.prompt("Definir votre ELO initial", String(profile?.currentElo ?? 1200));
    if (!proposed) {
      return;
    }

    const value = Number(proposed);
    if (Number.isNaN(value)) {
      return;
    }

    try {
      const response = await fetchJson<ProfileResponse>("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ initialElo: value, currentElo: value })
      });
      setProfile(response);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de mettre a jour l'ELO.");
    }
  }, [profile?.currentElo]);

  const handleOpenAnalysis = useCallback(() => {
    if (!analysisSource.length && !analysisProgress) {
      setError("Analyse complete disponible apres la fin de partie.");
      return;
    }
    setShowInsights(true);
    setInsightsView("full");
  }, [analysisProgress, analysisSource.length]);

  const handleOpenReviewGame = useCallback((game: StoredGame) => {
    setReviewGame(game);
    setReviewPly(game.moves.length);
    setAnalysisPly(null);
    setActiveSection("analysis");
    setError(null);
  }, []);

  const handleCloseReview = useCallback(() => {
    setReviewGame(null);
    setReviewPly(0);
    setAnalysisPly(null);
    setActiveSection("play");
  }, []);

  const handleReviewPrevious = useCallback(() => {
    if (reviewGame) {
      setReviewPly((value) => Math.max(0, value - 1));
      return;
    }

    if (analysisPly) {
      setAnalysisPly((value) => (value ? Math.max(1, value - 1) : value));
    }
  }, [analysisPly, reviewGame]);

  const handleReviewNext = useCallback(() => {
    if (reviewGame) {
      setReviewPly((value) => Math.min(reviewGame.moves.length, value + 1));
      return;
    }

    if (analysisPly) {
      setAnalysisPly((value) => (value ? Math.min(analysisSource.length, value + 1) : value));
    }
  }, [analysisPly, analysisSource.length, reviewGame]);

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
      handleNewGame();
      setActiveSection("settings");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de se deconnecter.");
    }
  }, [handleNewGame]);

  const squareStyles = useMemo(() => {
    const styles: Record<string, CSSProperties> = {};

    if (isReviewMode) {
      const uci = reviewGame?.moves[reviewPly - 1];
      const parsed = uci ? parseUci(uci) : null;
      if (parsed) {
        styles[parsed.from] = { background: "rgba(245, 158, 11, 0.30)" };
        styles[parsed.to] = { background: "rgba(245, 158, 11, 0.30)" };
      }
      return styles;
    }

    if (analysisPly && analysisSource[analysisPly - 1]) {
      const row = analysisSource[analysisPly - 1];
      const move = parseUci(row.moveUci);
      if (move) {
        styles[move.from] = { background: "rgba(56, 189, 248, 0.28)" };
        styles[move.to] = { background: "rgba(56, 189, 248, 0.28)" };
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
  }, [analysisPly, analysisSource, isReviewMode, moves, reviewGame, reviewPly, selectedSquare, targetHints]);

  const totalGames = history.length;
  const wins = history.filter((game) => game.result === "win").length;
  const losses = history.filter((game) => game.result === "loss").length;
  const draws = history.filter((game) => game.result === "draw").length;

  const selectedTimelinePly = isReviewMode ? Math.max(reviewPly, 1) : Math.max(analysisPly ?? moves.length, 1);

  const showAnalysisSide = isFocusMode || activeSection === "analysis" || activeSection === "play";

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
          onSelect={setActiveSection}
          onToggleCollapse={() => setIsSidebarCollapsed((value) => !value)}
        />
      )}

      <section className={clsx("center-column panel", isFocusMode && "center-column-focus")}>
        {!isFocusMode && (
          <header className="center-header">
            <div className="header-title-wrap">
              <h2 className="center-title">Echec Pro Arena</h2>
              <p className="center-subtitle">{status}</p>
            </div>

            <div className="header-actions">
              {authUser && <span className="status-pill">{authUser.username}</span>}
              {(isReviewMode || analysisPly) && (
                <button type="button" className="ghost-btn icon-btn" onClick={handleReviewPrevious} aria-label="Coup precedent">
                  &larr;
                </button>
              )}
            </div>
          </header>
        )}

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
            <button
              type="button"
              className="ghost-btn fullscreen-floating-btn"
              onClick={() => setIsFocusMode((value) => !value)}
              aria-label={isFocusMode ? "Quitter le plein ecran" : "Passer en plein ecran"}
            >
              <svg viewBox="0 0 24 24" className="menu-icon-svg" aria-hidden>
                <path fill="currentColor" d="M7 14H5v5h5v-2H7v-3zm12 3h-3v2h5v-5h-2v3zM7 7h3V5H5v5h2V7zm12 3h2V5h-5v2h3v3z" />
              </svg>
            </button>

            <div className="board-zone">
              {!isFocusMode && <CapturedPieces title="Captures blanches" pieces={capturedState.byWhite} score={capturedState.whiteAdvantage} capturedColor="b" />}

              <div className="board-stage" ref={boardStageRef}>
                <div className="board-shell">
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

              {!isFocusMode && <CapturedPieces title="Captures noires" pieces={capturedState.byBlack} score={capturedState.blackAdvantage} capturedColor="w" />}
            </div>

            {!isFocusMode && (
              <footer className="center-footer">
                <div className="footer-pills">
                  <span className="status-pill">{opening ?? "Ouverture inconnue"}</span>
                  <span className="status-pill">Bot: {botThinking ? "En calcul" : "Pret"}</span>
                  <span className="status-pill">ELO bot: {botElo}</span>
                </div>

                <div className="footer-actions">
                  <button type="button" onClick={handleReplay} className="action-btn rounded-xl px-3 py-2 text-sm font-semibold text-white">
                    Rejouer
                  </button>
                  {isReviewMode || analysisPly ? (
                    <>
                      <button type="button" onClick={handleReviewPrevious} className="ghost-btn rounded-xl px-3 py-2 text-sm">
                        Coup precedent
                      </button>
                      <button type="button" onClick={handleReviewNext} className="ghost-btn rounded-xl px-3 py-2 text-sm">
                        Coup suivant
                      </button>
                      <button type="button" onClick={handleCloseReview} className="ghost-btn rounded-xl px-3 py-2 text-sm">
                        Quitter review
                      </button>
                    </>
                  ) : (
                    <label className="slider-box rounded-xl border border-[color:var(--border)] px-3 py-2 text-sm">
                      ELO bot: {botElo}
                      <input
                        type="range"
                        min={600}
                        max={2800}
                        step={50}
                        value={botElo}
                        onChange={(event) => setBotElo(Number(event.target.value))}
                        className="mt-1 w-full accent-sky-500"
                      />
                    </label>
                  )}
                </div>
              </footer>
            )}
          </>
        )}

        {error && <div className="error-banner">{error}</div>}
      </section>

      <aside className={clsx("right-column panel", isFocusMode && "right-column-focus")}>
        <div className="right-header">
          <h3>{isFocusMode ? "Analyse" : activeSection === "play" ? "Historique" : activeSection === "analysis" ? "Analyse" : activeSection === "games" ? "Parties" : activeSection === "settings" ? "Parametres" : "Statistiques"}</h3>
          {analysisProgress && (
            <span className="right-progress">
              Analyse: {analysisProgress.done}/{analysisProgress.total}
            </span>
          )}
        </div>

        {showAnalysisSide && (
          <>
            <EvaluationChart analysis={analysisSource} />
            <ReviewTimeline
              analysis={analysisSource}
              selectedPly={selectedTimelinePly}
              onSelectPly={(ply) => {
                if (reviewGame) {
                  setReviewPly(ply);
                  return;
                }
                if (analysisSource[ply - 1]) {
                  setAnalysisPly(ply);
                  setActiveSection("analysis");
                }
              }}
            />
          </>
        )}

        {!isFocusMode && (activeSection === "games" || activeSection === "play") && (
          <div className="history-card">
            <div className="history-head">
              <h4>Parties recentes</h4>
              <button type="button" className="ghost-btn rounded-xl px-2 py-1 text-xs" onClick={handleResetHistory} disabled={isResettingHistory}>
                {isResettingHistory ? "Reset..." : "Reset"}
              </button>
            </div>
            <div className="history-list">
              {history.map((entry) => (
                <button key={entry.id} type="button" className="history-item" onClick={() => handleOpenReviewGame(entry)}>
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

        {!isFocusMode && (activeSection === "stats" || activeSection === "play") && (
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

        {!isFocusMode && activeSection === "settings" && (
          <>
            <div className="settings-card">
              <h4>Parametres de jeu</h4>
              <div className="settings-grid">
                <div className="settings-row">ELO joueur: {profile?.currentElo ?? "..."}</div>
                <button type="button" className="ghost-btn rounded-xl px-3 py-2 text-sm" onClick={handleSetInitialElo}>
                  Definir ELO
                </button>
                <button type="button" className="ghost-btn rounded-xl px-3 py-2 text-sm" onClick={handleNewGame}>
                  Restart
                </button>
                <button type="button" className="ghost-btn rounded-xl px-3 py-2 text-sm" onClick={handleOpenAnalysis}>
                  Analyse
                </button>
                <button type="button" className="ghost-btn rounded-xl px-3 py-2 text-sm" onClick={() => setIsSoundOn((value) => !value)}>
                  {isSoundOn ? "Son: ON" : "Son: OFF"}
                </button>
                <button type="button" className="ghost-btn rounded-xl px-3 py-2 text-sm" onClick={() => setIsDark((value) => !value)}>
                  {isDark ? "Mode clair" : "Mode sombre"}
                </button>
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

        {!isFocusMode && (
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
        )}
      </aside>

      <GameEndEffects visible={showEndFx} result={gameResult} />

      <PostGameInsightsModal
        open={showInsights}
        result={gameResult}
        analysis={analysisSource}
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
