"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Chess, Move, Square } from "chess.js";
import clsx from "clsx";
import { EvaluationChart } from "@/components/chess/EvaluationChart";
import { PromotionDialog } from "@/components/chess/PromotionDialog";
import { analyzeGame, summarizeAnalysis } from "@/lib/chess/analysis";
import { qualityLabel } from "@/lib/chess/classification";
import { detectOpening } from "@/lib/openings";
import { playSound, setSoundEnabled } from "@/lib/sounds";
import { stockfishClient } from "@/lib/stockfish/client";
import { GameResult, MoveAnalysis, ProfileResponse, StoredGame } from "@/lib/types";

const Chessboard = dynamic(() => import("react-chessboard").then((module) => module.Chessboard), {
  ssr: false
});

const DEFAULT_BOT_ELO = Number(process.env.NEXT_PUBLIC_DEFAULT_BOT_ELO ?? "600");
const ENGINE_DEBUG = process.env.NEXT_PUBLIC_ENGINE_DEBUG === "1";

type PromotionChoice = {
  from: Square;
  to: Square;
  color: "w" | "b";
};

/**
 * Map bot ELO to practical Stockfish knobs.
 */
function getBotConfig(elo: number) {
  const clamped = Math.max(600, Math.min(2800, elo));
  const ratio = (clamped - 600) / 2200;
  return {
    skillLevel: Math.round(2 + ratio * 10),
    depth: Math.round(4 + ratio * 4),
    movetime: Math.round(35 + ratio * 165)
  };
}

/**
 * Convert verbose move into UCI format for replay/storage.
 */
function toUci(move: Move): string {
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}

/**
 * Resolve result from white player perspective.
 */
function getGameResultFromWhitePerspective(game: Chess): GameResult {
  if (game.isCheckmate()) {
    return game.turn() === "b" ? "win" : "loss";
  }
  return "draw";
}

/**
 * Build user-facing status line.
 */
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

/**
 * Tiny fetch helper with typed JSON response.
 */
async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  if (!response.ok) {
    throw new Error(`Erreur API (${response.status})`);
  }
  return (await response.json()) as T;
}

export function ChessApp() {
  const gameRef = useRef(new Chess());
  const finalizedRef = useRef(false);
  const isMountedRef = useRef(true);
  const playAreaRef = useRef<HTMLDivElement | null>(null);

  const [fen, setFen] = useState(gameRef.current.fen());
  const [moves, setMoves] = useState<Move[]>([]);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [possibleSquares, setPossibleSquares] = useState<Square[]>([]);
  const [promotion, setPromotion] = useState<PromotionChoice | null>(null);
  const [botElo, setBotElo] = useState(Number.isFinite(DEFAULT_BOT_ELO) ? DEFAULT_BOT_ELO : 1400);
  const [botThinking, setBotThinking] = useState(false);
  const [isReplaying, setIsReplaying] = useState(false);
  const [lastReplayMoves, setLastReplayMoves] = useState<string[]>([]);
  const [analysis, setAnalysis] = useState<MoveAnalysis[]>([]);
  const [analysisProgress, setAnalysisProgress] = useState<{ done: number; total: number } | null>(null);
  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [history, setHistory] = useState<StoredGame[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isDark, setIsDark] = useState(true);
  const [isSoundOn, setIsSoundOn] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isFallbackFullscreen, setIsFallbackFullscreen] = useState(false);
  const botTurnIdRef = useRef(0);

  const isFullscreenMode = isNativeFullscreen || isFallbackFullscreen;

  /**
   * Sync React state with chess.js mutable game object.
   */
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

  useEffect(() => {
    isMountedRef.current = true;
    void Promise.all([loadProfile(), loadHistory()]).catch((err) => {
      setError(err instanceof Error ? err.message : "Impossible de charger les donnees initiales.");
    });
    const soundPref = window.localStorage.getItem("echec-sound") === "on";
    if (soundPref) {
      playSound("start");
    }
    return () => {
      isMountedRef.current = false;
      stockfishClient.dispose();
    };
  }, [loadHistory, loadProfile]);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("echec-theme");
    const dark = savedTheme ? savedTheme === "dark" : true;
    setIsDark(dark);
    document.documentElement.classList.toggle("dark", dark);
  }, []);

  useEffect(() => {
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
    const onFullscreenChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!isFallbackFullscreen) {
      document.body.style.overflow = "";
      return;
    }
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isFallbackFullscreen]);

  const opening = useMemo(() => detectOpening(moves.map((move) => move.san)), [moves]);
  const status = getStatus(gameRef.current, botThinking);
  const analysisSummary = useMemo(() => summarizeAnalysis(analysis), [analysis]);

  /**
   * Generic move executor for player/bot.
   */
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
        setPossibleSquares([]);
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

  /**
   * Click selection for legal targets highlight.
   */
  const handleSquareSelection = useCallback(
    (square: string) => {
      if (botThinking || isReplaying || gameRef.current.turn() !== "w") {
        return;
      }

      const sq = square as Square;
      const game = gameRef.current;

      if (selectedSquare && possibleSquares.includes(sq)) {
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
        setPossibleSquares([]);
        return;
      }

      const piece = game.get(sq);

      if (!piece || piece.color !== "w") {
        setSelectedSquare(null);
        setPossibleSquares([]);
        return;
      }

      const legal = game.moves({ square: sq, verbose: true }).map((move) => move.to);
      setSelectedSquare(sq);
      setPossibleSquares(legal);
    },
    [botThinking, isReplaying, makeMove, possibleSquares, selectedSquare]
  );

  /**
   * Drag and drop handler for white user side.
   */
  const handlePlayerDrop = useCallback(
    (sourceSquare: string, targetSquare: string, piece: string) => {
      if (botThinking || isReplaying || gameRef.current.turn() !== "w") {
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
    [botThinking, isReplaying, makeMove]
  );

  /**
   * Persist finished game and update ELO/profile.
   */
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

  /**
   * Compute deep post-game analysis and suggestions.
   */
  const runPostGameAnalysis = useCallback(async () => {
    if (finalizedRef.current) {
      return;
    }
    finalizedRef.current = true;

    const currentMoves = gameRef.current.history({ verbose: true });
    setLastReplayMoves(currentMoves.map((move) => toUci(move)));

    if (!currentMoves.length) {
      return;
    }

    try {
      setAnalysisProgress({ done: 0, total: currentMoves.length });
      const rows = await analyzeGame({
        moves: currentMoves,
        onProgress: (done, total) => setAnalysisProgress({ done, total })
      });
      setAnalysis(rows);
      await saveFinishedGame(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analyse post-partie indisponible.");
    } finally {
      setAnalysisProgress(null);
    }
  }, [saveFinishedGame]);

  useEffect(() => {
    if (gameRef.current.isGameOver()) {
      void runPostGameAnalysis();
    }
  }, [fen, runPostGameAnalysis]);

  /**
   * Bot loop: ask Stockfish for best move when black to move.
   */
  useEffect(() => {
    const game = gameRef.current;
    if (isReplaying || game.isGameOver() || game.turn() !== "b") {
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
          if (ENGINE_DEBUG) {
            console.warn("[BOT] error fallback", {
              turnId: currentTurnId,
              error: err instanceof Error ? err.message : "unknown"
            });
          }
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
  }, [botElo, fen, isReplaying, makeMove]);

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

  const handleUndo = useCallback(() => {
    if (botThinking || isReplaying) {
      return;
    }

    const game = gameRef.current;
    if (game.history().length === 0) {
      return;
    }

    game.undo();
    if (game.turn() === "b" && game.history().length > 0) {
      game.undo();
    }

    finalizedRef.current = false;
    setAnalysis([]);
    setAnalysisProgress(null);
    refreshState();
  }, [botThinking, isReplaying, refreshState]);

  const handleNewGame = useCallback(() => {
    gameRef.current = new Chess();
    finalizedRef.current = false;
    setAnalysis([]);
    setAnalysisProgress(null);
    setPromotion(null);
    setSelectedSquare(null);
    setPossibleSquares([]);
    setIsReplaying(false);
    playSound("start");
    refreshState();
  }, [refreshState]);

  const handleReplay = useCallback(async () => {
    if (!lastReplayMoves.length || botThinking) {
      return;
    }

    setIsReplaying(true);
    gameRef.current = new Chess();
    refreshState();

    for (let i = 0; i < lastReplayMoves.length; i += 1) {
      const uci = lastReplayMoves[i];
      const from = uci.slice(0, 2) as Square;
      const to = uci.slice(2, 4) as Square;
      const promotionPiece = (uci[4] as "q" | "r" | "b" | "n" | undefined) ?? undefined;
      gameRef.current.move({ from, to, promotion: promotionPiece });
      refreshState();
      await new Promise((resolve) => setTimeout(resolve, 280));
    }

    setIsReplaying(false);
  }, [botThinking, lastReplayMoves, refreshState]);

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

  /**
   * Browser fullscreen with fixed-layout fallback.
   */
  const toggleFullscreenMode = useCallback(async () => {
    const target = playAreaRef.current;
    if (!target) {
      return;
    }

    if (document.fullscreenElement) {
      await document.exitFullscreen();
      setIsFallbackFullscreen(false);
      return;
    }

    if (document.fullscreenEnabled && typeof target.requestFullscreen === "function") {
      try {
        await target.requestFullscreen();
        return;
      } catch {
        // Fallback mode below if browser blocks native fullscreen.
      }
    }

    setIsFallbackFullscreen((value) => !value);
  }, []);

  const squareStyles = useMemo(() => {
    const styles: Record<string, CSSProperties> = {};

    if (selectedSquare) {
      styles[selectedSquare] = { background: "rgba(16, 185, 129, 0.32)" };
    }

    possibleSquares.forEach((square) => {
      styles[square] = {
        background: "radial-gradient(circle, rgba(14,165,233,0.50) 27%, rgba(14,165,233,0) 30%)"
      };
    });

    const lastMove = moves[moves.length - 1];
    if (lastMove) {
      styles[lastMove.from] = { background: "rgba(245, 158, 11, 0.35)" };
      styles[lastMove.to] = { background: "rgba(245, 158, 11, 0.35)" };
    }

    return styles;
  }, [moves, possibleSquares, selectedSquare]);

  return (
    <main className="app-shell mx-auto flex min-h-screen w-full max-w-[1720px] flex-col px-3 py-4 md:px-6 lg:py-6">
      {!isFullscreenMode && (
        <header className="topbar mb-4 grid gap-3 md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <h1 className="topbar-title text-2xl font-bold tracking-tight md:text-3xl">Echec Pro Arena</h1>
            <p className="topbar-sub text-sm">Mode entrainement premium avec Stockfish, analyse et progression ELO.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="status-pill capsule">ELO joueur: {profile?.currentElo ?? "..."}</span>
            <button type="button" className="ghost-btn rounded-xl px-3 py-2 text-sm" onClick={handleSetInitialElo}>
              Definir ELO initial
            </button>
            <button type="button" className="ghost-btn rounded-xl px-3 py-2 text-sm" onClick={() => setIsSoundOn((value) => !value)}>
              {isSoundOn ? "Son: ON" : "Son: OFF"}
            </button>
            <button type="button" className="ghost-btn rounded-xl px-3 py-2 text-sm" onClick={() => setIsDark((value) => !value)}>
              {isDark ? "Mode clair" : "Mode sombre"}
            </button>
          </div>
        </header>
      )}

      <section className={clsx("grid flex-1 gap-4", isFullscreenMode ? "grid-cols-1" : "grid-cols-1 2xl:grid-cols-[minmax(320px,790px)_minmax(300px,360px)_minmax(300px,390px)]")}>
        <div
          ref={playAreaRef}
          className={clsx(
            "panel play-panel relative overflow-hidden p-3 md:p-4",
            isFallbackFullscreen && "fixed inset-0 z-50 m-0 rounded-none border-0"
          )}
        >
          <div className="absolute -left-16 -top-16 h-48 w-48 rounded-full bg-sky-500/20 blur-3xl" />
          <div className="absolute -bottom-16 -right-12 h-48 w-48 rounded-full bg-emerald-500/15 blur-3xl" />

          <div className="relative mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="status-pill">{status}</div>
              <div className="status-pill">{opening ?? "Ouverture inconnue"}</div>
            </div>
            <button
              type="button"
              className="ghost-btn rounded-xl px-3 py-2 text-sm"
              onClick={toggleFullscreenMode}
            >
              {isFullscreenMode ? "Quitter plein ecran" : "Plein ecran"}
            </button>
          </div>

          {!isFullscreenMode && (
            <div className="stat-grid mb-3 grid grid-cols-3 gap-2 text-xs">
              <div className="stat-card">
                <div className="text-[color:var(--text-soft)]">Coups joues</div>
                <div className="text-base font-semibold">{moves.length}</div>
              </div>
              <div className="stat-card">
                <div className="text-[color:var(--text-soft)]">Bot</div>
                <div className="text-base font-semibold">{botThinking ? "En calcul" : "Pret"}</div>
              </div>
              <div className="stat-card">
                <div className="text-[color:var(--text-soft)]">ELO bot</div>
                <div className="text-base font-semibold">{botElo}</div>
              </div>
            </div>
          )}

          <div className="relative mx-auto w-full max-w-[760px] rounded-2xl border border-white/10 bg-black/10 p-2 backdrop-blur-sm">
            <Chessboard
              id="main-board"
              position={fen}
              onPieceDrop={handlePlayerDrop}
              onSquareClick={handleSquareSelection}
              boardOrientation="white"
              customSquareStyles={squareStyles}
              animationDuration={220}
              arePiecesDraggable={!botThinking && !gameRef.current.isGameOver() && !isReplaying}
            />
          </div>

          <div className="relative mt-4 grid grid-cols-2 gap-2 md:grid-cols-5">
            <button type="button" onClick={handleReplay} className="action-btn rounded-xl px-3 py-2 text-sm font-semibold text-white">
              Rejouer
            </button>
            <button type="button" onClick={handleUndo} className="ghost-btn rounded-xl px-3 py-2 text-sm">
              Undo
            </button>
            <button type="button" onClick={handleNewGame} className="ghost-btn rounded-xl px-3 py-2 text-sm">
              Nouvelle partie
            </button>
            <label className="col-span-2 rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-panel)]/70 px-3 py-2 text-sm">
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
          </div>

          {error && (
            <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
              {error}
            </div>
          )}
        </div>

        {!isFullscreenMode && (
          <aside className="panel side-panel flex flex-col p-3 md:p-4">
            <h2 className="side-section-title text-lg font-semibold">Historique des coups</h2>
            <p className="mb-2 text-xs text-[color:var(--text-soft)]">Dernier coup surligne sur l&apos;echiquier.</p>
            <div className="scroll-surface max-h-[330px] overflow-y-auto rounded-xl border border-[color:var(--border)] p-2">
              <div className="grid grid-cols-[36px_1fr_1fr] gap-1 text-sm">
                {Array.from({ length: Math.ceil(moves.length / 2) }).map((_, index) => {
                  const whiteMove = moves[index * 2];
                  const blackMove = moves[index * 2 + 1];
                  return (
                    <div key={`move-${index}`} className="contents">
                      <div className="text-[color:var(--text-soft)]">{index + 1}.</div>
                      <div className="rounded px-1 py-0.5">{whiteMove?.san ?? "-"}</div>
                      <div className="rounded px-1 py-0.5">{blackMove?.san ?? "-"}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <h3 className="mt-4 text-sm font-semibold uppercase tracking-wide text-[color:var(--text-soft)]">Parties recentes</h3>
            <div className="mt-2 max-h-[280px] space-y-2 overflow-y-auto">
              {history.map((entry) => (
                <div key={entry.id} className="rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-panel)]/80 p-2 text-xs shadow-[0_8px_18px_-12px_rgba(2,132,199,0.45)]">
                  <div className="flex items-center justify-between">
                    <span
                      className={clsx(
                        "font-semibold",
                        entry.result === "win" && "text-emerald-500",
                        entry.result === "loss" && "text-rose-500",
                        entry.result === "draw" && "text-amber-500"
                      )}
                    >
                      {entry.result === "win" ? "Victoire" : entry.result === "loss" ? "Defaite" : "Nul"}
                    </span>
                    <span>vs bot {entry.botElo}</span>
                  </div>
                  <div className="text-[color:var(--text-soft)]">{entry.opening || "Ouverture non reconnue"}</div>
                  <div className="text-[color:var(--text-soft)]">
                    {new Date(entry.createdAt).toLocaleString("fr-FR")} | ELO {entry.eloBefore} -&gt; {entry.eloAfter}
                  </div>
                </div>
              ))}
            </div>
          </aside>
        )}

        {!isFullscreenMode && (
          <aside className="panel side-panel flex flex-col gap-3 p-3 md:p-4">
            <h2 className="side-section-title text-lg font-semibold">Analyse post-partie</h2>
            {analysisProgress && (
              <div className="rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-panel)]/60 px-3 py-2 text-sm text-[color:var(--text-soft)]">
                Analyse en cours: {analysisProgress.done}/{analysisProgress.total}
              </div>
            )}

            <EvaluationChart analysis={analysis} />

            <div className="rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-panel)]/65 p-2 text-sm">
              <div className="mb-2 font-semibold">Repartition des coups</div>
              {Object.keys(analysisSummary).length === 0 ? (
                <div className="text-[color:var(--text-soft)]">Aucune donnee d&apos;analyse pour le moment.</div>
              ) : (
                Object.entries(analysisSummary).map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between">
                    <span>{label}</span>
                    <span>{value}</span>
                  </div>
                ))
              )}
            </div>

            <div className="scroll-surface max-h-[320px] space-y-2 overflow-y-auto">
              {analysis.map((row) => (
                <div key={`analysis-${row.ply}`} className="rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-panel)]/80 p-2 text-xs shadow-[0_8px_18px_-12px_rgba(14,165,233,0.45)]">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      {row.ply}. {row.moveSan}
                    </span>
                    <span className={clsx("font-semibold", `quality-${row.quality}`)}>{qualityLabel(row.quality)}</span>
                  </div>
                  <div className="text-[color:var(--text-soft)]">Delta {Math.round(row.delta)} cp | Best: {row.bestMoveUci || "n/a"}</div>
                  <div className="text-[color:var(--text-soft)]">{row.suggestion}</div>
                </div>
              ))}
            </div>
          </aside>
        )}
      </section>

      <PromotionDialog
        open={Boolean(promotion)}
        color={promotion?.color ?? "w"}
        onSelect={handlePromotion}
        onClose={() => setPromotion(null)}
      />
    </main>
  );
}
