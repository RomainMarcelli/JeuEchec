"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Chess, Move, Square } from "chess.js";
import clsx from "clsx";
import { PromotionDialog } from "@/components/chess/PromotionDialog";
import { GameEndEffects } from "@/components/chess/GameEndEffects";
import { PostGameInsightsModal } from "@/components/chess/PostGameInsightsModal";
import { PostGameReviewLoader } from "@/components/chess/PostGameReviewLoader";
import { LeftSidebar, type AppSection } from "@/components/chess/LeftSidebar";
import { type PlayerColorPreference } from "@/components/chess/settings/ColorSelector";
import { SettingsToast, type SettingsToastState } from "@/components/chess/settings/SettingsToast";
import { AuthPanel } from "@/components/chess/chess-app/AuthPanel";
import { PlaySection } from "@/components/chess/chess-app/PlaySection";
import { AnalysisSection } from "@/components/chess/chess-app/sections/AnalysisSection";
import { GamesSection } from "@/components/chess/chess-app/sections/GamesSection";
import { StatsSection } from "@/components/chess/chess-app/sections/StatsSection";
import { GameSettingsSection } from "@/components/chess/chess-app/sections/GameSettingsSection";
import { AccountSection } from "@/components/chess/chess-app/sections/AccountSection";
import {
  analyzeGameStaged,
  buildActionableReport,
  explainBestMoveChoice,
  formatBestMoveUci,
  summarizeAnalysis
} from "@/lib/chess/analysis";
import { detectOpening } from "@/lib/openings";
import { playSound, setSoundEnabled } from "@/lib/sounds";
import { analysisStockfishClient, liveEvalStockfishClient } from "@/lib/stockfish/client";
import { realtimeClient } from "@/lib/realtime/client";
import { computeJitter, describeNetwork, gradeNetwork } from "@/lib/network-quality";
import { DEFAULT_TIME_CONTROL, sanitizeTimeControl, TIME_CONTROL_PRESETS } from "@/lib/time-control";
import {
  AnalysisScope,
  AuthUser,
  GameResult,
  LiveGameState,
  MoveAnalysis,
  ProfileResponse,
  StoredGame,
  TimeControl,
  TimeControlPreset
} from "@/lib/types";
import {
  AuthFormState,
  BestMoveCoachState,
  ClockState,
  NetworkQualityState,
  NextGameConfig,
  PersistedGameState,
  PremoveChoice,
  TargetHint,
  buildInitialClock,
  buildReviewFen,
  coerceLiveGame,
  computeCapturedState,
  createFenWithTurn,
  delay,
  deriveSanMoves,
  fetchJson,
  formatClock,
  formatTimeControlBadge,
  formatTimeControlDisplay,
  getBotConfig,
  getGameResultFromPlayerPerspective,
  normalizePlayableElo,
  parseUci,
  replayFromUciMoves,
  toUci
} from "@/components/chess/chess-app/helpers";

const Chessboard = dynamic(() => import("react-chessboard").then((module) => module.Chessboard), {
  ssr: false
});

const DEFAULT_BOT_ELO = Number(process.env.NEXT_PUBLIC_DEFAULT_BOT_ELO ?? "600");
const ENGINE_DEBUG = process.env.NEXT_PUBLIC_ENGINE_DEBUG === "1";
// Timings UX fin de partie: animation, puis loader d'analyse, puis recapitulatif.
const END_GAME_FX_MS = 2200;
const POSTGAME_LOADER_MIN_MS = 850;
const HISTORY_RESET_KEY = "echec-history-reset-v2";
const ANALYSIS_SCOPE_KEY = "echec-analysis-scope";
const ACTIVE_GAME_KEY = "echec-active-game-v1";
const COACH_MODE_KEY = "echec-coach-mode-v1";
const TIME_CONTROL_KEY = "echec-time-control-v2";
const TIME_CONTROL_STATE_KEY = "echec-time-control-state-v1";
const PLAYER_COLOR_KEY = "echec-player-color-v1";

type PromotionChoice = {
  from: Square;
  to: Square;
  color: "w" | "b";
};

function areMovesEquivalent(left: Move[], right: Move[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let i = 0; i < left.length; i += 1) {
    if (left[i].san !== right[i].san) {
      return false;
    }
    if (left[i].from !== right[i].from || left[i].to !== right[i].to || left[i].promotion !== right[i].promotion) {
      return false;
    }
  }
  return true;
}

export function ChessApp() {
  const gameRef = useRef(new Chess());
  const finalizedRef = useRef(false);
  const isMountedRef = useRef(true);
  const botTurnIdRef = useRef(0);
  const boardStageRef = useRef<HTMLDivElement | null>(null);
  const hasRestoredGameRef = useRef(false);
  const hasReconnectedRef = useRef(false);
  const latencySamplesRef = useRef<number[]>([]);
  const pendingNextGameConfigRef = useRef<NextGameConfig | null>(null);
  const liveCommitQueueRef = useRef<Promise<void>>(Promise.resolve());
  const botTurnLockRef = useRef<{ key: string | null; inFlight: boolean }>({ key: null, inFlight: false });
  const lastAcceptedSnapshotRef = useRef<{ movesCount: number; updatedAtMs: number }>({
    movesCount: 0,
    updatedAtMs: 0
  });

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
  const [analysisStage, setAnalysisStage] = useState<"idle" | "quick" | "deep">("idle");
  const [coachMode, setCoachMode] = useState(false);
  const [liveGameId, setLiveGameId] = useState<string | null>(null);
  const [liveReconnectToken, setLiveReconnectToken] = useState<string | null>(null);
  const [liveSyncState, setLiveSyncState] = useState<"idle" | "syncing" | "synced" | "error">("idle");
  const [networkQuality, setNetworkQuality] = useState<NetworkQualityState>({
    connection: "disconnected",
    latencyMs: null,
    jitterMs: null,
    grade: "offline"
  });

  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [history, setHistory] = useState<StoredGame[]>([]);
  const [eloInput, setEloInput] = useState("600");
  const [timeControl, setTimeControl] = useState<TimeControl>(DEFAULT_TIME_CONTROL);
  const [clockState, setClockState] = useState<ClockState>(() => buildInitialClock(DEFAULT_TIME_CONTROL));
  const [preferredPlayerColor, setPreferredPlayerColor] = useState<PlayerColorPreference>("white");
  const [currentPlayerColor, setCurrentPlayerColor] = useState<"white" | "black">("white");
  const [isGameConfigOpen, setIsGameConfigOpen] = useState(false);
  const [configColorDraft, setConfigColorDraft] = useState<PlayerColorPreference>("white");
  const [configPresetDraft, setConfigPresetDraft] = useState<TimeControlPreset>("unlimited");
  const [configMinutesDraft, setConfigMinutesDraft] = useState("7");
  const [configIncrementDraft, setConfigIncrementDraft] = useState("3");
  const [settingsToast, setSettingsToast] = useState<SettingsToastState | null>(null);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authForm, setAuthForm] = useState<AuthFormState>({ username: "", email: "", password: "" });

  const [error, setError] = useState<string | null>(null);
  const [isDark, setIsDark] = useState(true);
  const [isSoundOn, setIsSoundOn] = useState(false);

  const [showEndFx, setShowEndFx] = useState(false);
  const [gameResult, setGameResult] = useState<GameResult | null>(null);
  const [forcedResult, setForcedResult] = useState<GameResult | null>(null);
  const [showInsights, setShowInsights] = useState(false);
  const [insightsView, setInsightsView] = useState<"summary" | "full">("summary");
  const [bestMoveCoach, setBestMoveCoach] = useState<BestMoveCoachState | null>(null);
  const [isPostGameReviewLoading, setIsPostGameReviewLoading] = useState(false);

  const [activeSection, setActiveSection] = useState<AppSection>("play");
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [boardSize, setBoardSize] = useState(680);

  const [reviewGame, setReviewGame] = useState<StoredGame | null>(null);
  const [reviewPly, setReviewPly] = useState(0);
  const [isResettingHistory, setIsResettingHistory] = useState(false);
  const [premove, setPremove] = useState<PremoveChoice | null>(null);
  const [actionableReport, setActionableReport] = useState<{ strengths: string[]; priorities: string[]; nextExercise: string } | null>(null);

  const isReviewMode = Boolean(reviewGame);
  const playerSide = currentPlayerColor === "black" ? "b" : "w";
  const botSide = playerSide === "w" ? "b" : "w";
  const isUnlimitedTime = timeControl.preset === "unlimited";
  // Local board is authoritative for UX; live sync must never block playing.
  const isLiveReady = !authUser || liveSyncState !== "syncing";
  const preferredColorLabel =
    preferredPlayerColor === "white" ? "Blancs" : preferredPlayerColor === "black" ? "Noirs" : "Aleatoire";
  const activeColorLabel = currentPlayerColor === "white" ? "Blancs" : "Noirs";

  const refreshState = useCallback(() => {
    if (!isMountedRef.current) {
      return;
    }
    const nextFen = gameRef.current.fen();
    const nextMoves = gameRef.current.history({ verbose: true });
    setFen((previous) => (previous === nextFen ? previous : nextFen));
    setMoves((previous) => (areMovesEquivalent(previous, nextMoves) ? previous : nextMoves));
  }, []);

  const applyLiveGameState = useCallback(
    (live: LiveGameState, options?: { preserveAnalysis?: boolean }) => {
      const replay = replayFromUciMoves(live.moves);
      if (replay.fen() !== live.fen) {
        try {
          replay.load(live.fen);
        } catch {
          // Keep reconstructed replay as fallback.
        }
      }

      gameRef.current = replay;
      setTimeControl(live.timeControl);
      setCurrentPlayerColor(live.playerColor);
      setClockState({
        whiteMs: live.clockWhiteMs,
        blackMs: live.clockBlackMs,
        active: live.turn
      });
      if (!options?.preserveAnalysis) {
        setAnalysis([]);
        setAnalysisPly(null);
      }
      refreshState();
      const updatedAtMs = Date.parse(live.updatedAt);
      lastAcceptedSnapshotRef.current = {
        movesCount: live.moves.length,
        updatedAtMs: Number.isFinite(updatedAtMs) ? updatedAtMs : Date.now()
      };
    },
    [refreshState]
  );

  const createLiveSession = useCallback(async () => {
    if (!authUser) {
      return null;
    }
    const pendingConfig = pendingNextGameConfigRef.current;
    const colorPreference = pendingConfig?.playerColorPreference ?? preferredPlayerColor;
    const liveTimeControl = pendingConfig?.timeControl ?? timeControl;
    const resolvedPlayerColor: "white" | "black" =
      colorPreference === "random" ? (Math.random() < 0.5 ? "white" : "black") : colorPreference;

    setLiveSyncState("syncing");
    const response = await fetchJson<{ game: LiveGameState }>("/api/v1/games", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerColor: resolvedPlayerColor,
        timeControl: liveTimeControl
      })
    });
    pendingNextGameConfigRef.current = null;

    setLiveGameId(response.game.id);
    setLiveReconnectToken(response.game.reconnectToken);
    setLiveSyncState("synced");
    applyLiveGameState(response.game);
    return response.game;
  }, [applyLiveGameState, authUser, preferredPlayerColor, timeControl]);

  const reconnectLiveSession = useCallback(
    async (targetGameId: string, token: string) => {
      setLiveSyncState("syncing");
      const response = await fetchJson<{ game: LiveGameState }>(`/api/v1/games/${targetGameId}/reconnect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reconnectToken: token })
      });

      setLiveGameId(response.game.id);
      setLiveReconnectToken(response.game.reconnectToken);
      setLiveSyncState("synced");
      applyLiveGameState(response.game, { preserveAnalysis: true });
      return response.game;
    },
    [applyLiveGameState]
  );

  const applyLiveSnapshot = useCallback(
    (live: LiveGameState) => {
      const currentMovesCount = gameRef.current.history().length;
      const currentFen = gameRef.current.fen();
      const snapshotMovesCount = live.moves.length;
      const snapshotUpdatedAtMsRaw = Date.parse(live.updatedAt);
      const snapshotUpdatedAtMs = Number.isFinite(snapshotUpdatedAtMsRaw) ? snapshotUpdatedAtMsRaw : 0;
      const lastAccepted = lastAcceptedSnapshotRef.current;

      const isOlderByMoveCount = snapshotMovesCount < currentMovesCount;
      const isOlderByTimestamp = snapshotUpdatedAtMs > 0 && snapshotUpdatedAtMs < lastAccepted.updatedAtMs;
      const isSameAgeWithDifferentBoard =
        snapshotMovesCount === currentMovesCount &&
        snapshotUpdatedAtMs > 0 &&
        snapshotUpdatedAtMs <= lastAccepted.updatedAtMs &&
        live.fen !== currentFen;

      if (isOlderByMoveCount || isOlderByTimestamp || isSameAgeWithDifferentBoard) {
        return;
      }

      const fenChanged = currentFen !== live.fen || currentMovesCount !== snapshotMovesCount;

      if (fenChanged) {
        applyLiveGameState(live, { preserveAnalysis: true });
        return;
      }

      setTimeControl(live.timeControl);
      setCurrentPlayerColor(live.playerColor);
      setClockState({
        whiteMs: live.clockWhiteMs,
        blackMs: live.clockBlackMs,
        active: live.turn
      });
      if (snapshotUpdatedAtMs > 0) {
        lastAcceptedSnapshotRef.current = {
          movesCount: snapshotMovesCount,
          updatedAtMs: Math.max(lastAccepted.updatedAtMs, snapshotUpdatedAtMs)
        };
      }
    },
    [applyLiveGameState]
  );

  const syncClockFromServer = useCallback(async () => {
    if (!liveGameId) {
      return;
    }

    const response = await fetchJson<{ game: LiveGameState }>(`/api/v1/games/${liveGameId}/clock`, { cache: "no-store" });
    setClockState({
      whiteMs: response.game.clockWhiteMs,
      blackMs: response.game.clockBlackMs,
      active: response.game.turn
    });
    setLiveSyncState("synced");
  }, [liveGameId]);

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
      realtimeClient.disconnect();
      liveEvalStockfishClient.dispose();
      analysisStockfishClient.dispose();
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

    const savedCoachMode = window.localStorage.getItem(COACH_MODE_KEY);
    setCoachMode(savedCoachMode === "on");

    const savedTimeControlState = window.localStorage.getItem(TIME_CONTROL_STATE_KEY);
    const savedTimeControlPreset = window.localStorage.getItem(TIME_CONTROL_KEY) as TimeControlPreset | null;
    const restoredTimeControl = savedTimeControlState
      ? sanitizeTimeControl(savedTimeControlState, DEFAULT_TIME_CONTROL)
      : savedTimeControlPreset && TIME_CONTROL_PRESETS[savedTimeControlPreset]
        ? TIME_CONTROL_PRESETS[savedTimeControlPreset]
        : DEFAULT_TIME_CONTROL;
    setTimeControl(restoredTimeControl);
    setClockState(buildInitialClock(restoredTimeControl));

    const savedPlayerColor = window.localStorage.getItem(PLAYER_COLOR_KEY) as PlayerColorPreference | null;
    if (savedPlayerColor === "white" || savedPlayerColor === "black" || savedPlayerColor === "random") {
      setPreferredPlayerColor(savedPlayerColor);
    } else {
      setPreferredPlayerColor("white");
    }

    liveEvalStockfishClient.prewarm();
    analysisStockfishClient.prewarm();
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
    window.localStorage.setItem(COACH_MODE_KEY, coachMode ? "on" : "off");
  }, [coachMode]);

  useEffect(() => {
    window.localStorage.setItem(TIME_CONTROL_KEY, timeControl.preset);
    window.localStorage.setItem(TIME_CONTROL_STATE_KEY, JSON.stringify(timeControl));
  }, [timeControl]);

  useEffect(() => {
    window.localStorage.setItem(PLAYER_COLOR_KEY, preferredPlayerColor);
  }, [preferredPlayerColor]);

  useEffect(() => {
    if (!settingsToast) {
      return;
    }
    const timeout = window.setTimeout(() => setSettingsToast(null), 2300);
    return () => window.clearTimeout(timeout);
  }, [settingsToast]);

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

      if (parsed.liveGameId) {
        setLiveGameId(parsed.liveGameId);
      }
      if (parsed.liveReconnectToken) {
        setLiveReconnectToken(parsed.liveReconnectToken);
      }

      if (Number.isFinite(parsed.botElo)) {
        setBotElo(normalizePlayableElo(parsed.botElo));
      }
      if (parsed.timeControl?.preset && TIME_CONTROL_PRESETS[parsed.timeControl.preset]) {
        setTimeControl(parsed.timeControl);
      }
      if (parsed.preferredPlayerColor === "white" || parsed.preferredPlayerColor === "black" || parsed.preferredPlayerColor === "random") {
        setPreferredPlayerColor(parsed.preferredPlayerColor);
      }
      if (parsed.currentPlayerColor === "white" || parsed.currentPlayerColor === "black") {
        setCurrentPlayerColor(parsed.currentPlayerColor);
      }
      if (parsed.clockState) {
        setClockState({
          whiteMs: parsed.clockState.whiteMs,
          blackMs: parsed.clockState.blackMs,
          active: parsed.clockState.active
        });
      }
      if (parsed.premove) {
        setPremove(parsed.premove);
      }
      if (parsed.forcedResult) {
        setForcedResult(parsed.forcedResult);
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
      hasReconnectedRef.current = false;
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
    if (!authUser || !hasRestoredGameRef.current || hasReconnectedRef.current) {
      return;
    }

    let cancelled = false;
    hasReconnectedRef.current = true;

    const ensureLiveState = async () => {
      try {
        if (liveGameId && liveReconnectToken) {
          const restored = await reconnectLiveSession(liveGameId, liveReconnectToken);
          if (restored.status !== "active") {
            await createLiveSession();
          }
          return;
        }
        await createLiveSession();
      } catch {
        if (!cancelled) {
          setLiveSyncState("error");
        }
      }
    };

    void ensureLiveState();
    return () => {
      cancelled = true;
    };
  }, [authUser, createLiveSession, liveGameId, liveReconnectToken, reconnectLiveSession]);

  useEffect(() => {
    if (!liveGameId) {
      realtimeClient.disconnect();
      return;
    }

    realtimeClient.connect(liveGameId);
    const unsubscribe = realtimeClient.subscribe((event) => {
      if (event.type === "reconnect_sync" || event.type === "game_state" || event.type === "move_committed") {
        const snapshot = coerceLiveGame((event as { snapshot?: unknown }).snapshot);
        if (!snapshot || snapshot.id !== liveGameId) {
          return;
        }
        applyLiveSnapshot(snapshot);
      }

      if (event.type === "connection_state") {
        setNetworkQuality((current) => {
          if (event.state === "disconnected" || event.state === "error") {
            latencySamplesRef.current = [];
            return {
              connection: event.state,
              latencyMs: null,
              jitterMs: null,
              grade: "offline"
            };
          }
          return {
            ...current,
            connection: event.state,
            grade: gradeNetwork(event.state, current.latencyMs, current.jitterMs)
          };
        });
      }

      if (event.type === "pong") {
        if (typeof event.clientTs !== "number") {
          return;
        }

        const sample = Math.max(1, Date.now() - event.clientTs);
        const nextSamples = [...latencySamplesRef.current, sample].slice(-8);
        latencySamplesRef.current = nextSamples;
        const avgLatency = Math.round(nextSamples.reduce((sum, value) => sum + value, 0) / nextSamples.length);
        const jitterMs = computeJitter(nextSamples);

        setNetworkQuality((current) => ({
          connection: current.connection === "connected" ? "connected" : current.connection,
          latencyMs: avgLatency,
          jitterMs,
          grade: gradeNetwork(current.connection, avgLatency, jitterMs)
        }));
      }
    });

    const heartbeatTimer = window.setInterval(() => {
      realtimeClient.send({ type: "ping", clientTs: Date.now() });
    }, 2500);
    realtimeClient.send({ type: "ping", clientTs: Date.now() });

    return () => {
      window.clearInterval(heartbeatTimer);
      unsubscribe();
      realtimeClient.disconnect();
    };
  }, [applyLiveSnapshot, liveGameId]);

  useEffect(() => {
    if (!authUser || !liveGameId || isUnlimitedTime || isReviewMode || Boolean(analysisPly) || showInsights || gameRef.current.isGameOver()) {
      return;
    }

    let cancelled = false;
    const sync = async () => {
      try {
        await syncClockFromServer();
      } catch {
        if (!cancelled) {
          setLiveSyncState("error");
        }
      }
    };

    void sync();
    const interval = window.setInterval(() => {
      void sync();
    }, 1000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [analysisPly, authUser, isReviewMode, isUnlimitedTime, liveGameId, showInsights, syncClockFromServer]);

  useEffect(() => {
    if (isReviewMode || analysisPly) {
      return;
    }
    setClockState((current) => ({
      ...current,
      active: gameRef.current.turn()
    }));
  }, [analysisPly, fen, isReviewMode]);

  useEffect(() => {
    if (moves.length > 0) {
      return;
    }
    setClockState(buildInitialClock(timeControl));
  }, [moves.length, timeControl]);

  useEffect(() => {
    if (!authUser || !liveGameId) {
      latencySamplesRef.current = [];
      setNetworkQuality({
        connection: "disconnected",
        latencyMs: null,
        jitterMs: null,
        grade: "offline"
      });
    }
  }, [authUser, liveGameId]);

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
      liveGameId,
      liveReconnectToken,
      botElo,
      moves: moves.map((move) => toUci(move)),
      analysis,
      analysisPly,
      analysisPreviewMode,
      lastReplayMoves,
      gameResult,
      finalized: finalizedRef.current,
      timeControl,
      clockState,
      premove,
      forcedResult,
      preferredPlayerColor,
      currentPlayerColor
    };

    window.localStorage.setItem(ACTIVE_GAME_KEY, JSON.stringify(payload));
  }, [
    analysis,
    analysisPly,
    analysisPreviewMode,
    authUser,
    botElo,
    clockState,
    forcedResult,
    gameResult,
    lastReplayMoves,
    liveGameId,
    liveReconnectToken,
    moves,
    premove,
    timeControl,
    preferredPlayerColor,
    currentPlayerColor
  ]);

  const updateBoardSize = useCallback(() => {
    const node = boardStageRef.current;
    if (!node) {
      return;
    }

    const rect = node.getBoundingClientRect();
    const chromeHeight = isFocusMode ? 38 : 118;
    const viewportWidthLimit = Math.max(0, window.innerWidth - (isFocusMode ? 72 : 120));
    const viewportHeightLimit = Math.max(0, window.innerHeight - chromeHeight);
    const widthLimit = Math.max(0, rect.width - 44);
    const heightLimit = rect.height > 0 ? Math.max(0, rect.height - 8) : viewportHeightLimit;
    const fromStage = Math.floor(Math.min(widthLimit, heightLimit));
    const fromViewport = Math.floor(Math.min(viewportWidthLimit, viewportHeightLimit));

    // Safety net: when transient layout returns a tiny stage (fullscreen toggle / first paint),
    // keep the board near viewport size instead of collapsing to its minimum.
    const next = Math.max(fromStage, fromViewport > 0 ? Math.min(fromViewport, fromStage > 0 ? fromStage + 160 : fromViewport) : 0);
    if (!Number.isFinite(next) || next <= 0) {
      return;
    }

    const minSize = isFocusMode ? 220 : 180;
    const maxSize = isFocusMode ? 1120 : 1040;
    setBoardSize(Math.max(minSize, Math.min(maxSize, next)));
  }, [isFocusMode]);

  useLayoutEffect(() => {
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
  const analysisPlayerSide = useMemo<"w" | "b">(
    () => (reviewGame?.playerColor === "black" ? "b" : playerSide),
    [playerSide, reviewGame?.playerColor]
  );
  const playerAnalysis = useMemo(() => analysisSource.filter((row) => row.side === analysisPlayerSide), [analysisSource, analysisPlayerSide]);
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

  const networkLabel = useMemo(() => describeNetwork(networkQuality.grade), [networkQuality.grade]);

  const networkClassName = useMemo(() => {
    if (networkQuality.grade === "excellent" || networkQuality.grade === "good") {
      return "network-chip-good";
    }
    if (networkQuality.grade === "fair") {
      return "network-chip-fair";
    }
    if (networkQuality.grade === "poor") {
      return "network-chip-poor";
    }
    return "network-chip-offline";
  }, [networkQuality.grade]);

  const commitMoveToLive = useCallback(
    async (payload: { moveUci: string; expectedPlyBefore: number; expectedFenBefore: string }) => {
      if (!liveGameId || liveSyncState === "error") {
        return;
      }

      const runCommit = async () => {
        try {
          const response = await fetchJson<{ game: LiveGameState; legal: boolean; appliedMoveUci: string | null }>(
            `/api/v1/games/${liveGameId}/move`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                moveUci: payload.moveUci,
                expectedPlyBefore: payload.expectedPlyBefore,
                expectedFenBefore: payload.expectedFenBefore
              })
            }
          );

          if (!response.legal) {
            applyLiveGameState(response.game, { preserveAnalysis: true });
            if (response.game.status !== "active") {
              // Do not reset the local board mid-game.
              // Mark live sync degraded and keep local gameplay uninterrupted.
              setLiveSyncState("error");
              setError(null);
              return;
            }
            return;
          }

          applyLiveSnapshot(response.game);
          realtimeClient.send({
            type: "move_committed",
            gameId: liveGameId,
            snapshot: response.game
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : "";
          const isInactiveSession = message.includes("Erreur API (409)") || message.includes("n'est plus active");
          if (isInactiveSession) {
            try {
              if (liveReconnectToken) {
                await reconnectLiveSession(liveGameId, liveReconnectToken);
                return;
              }
            } catch {
              // Ignore and fallback below.
            }
            setLiveSyncState("error");
            setError(null);
            return;
          }

          setLiveSyncState("error");
          setError(null);
          if (liveReconnectToken) {
            try {
              await reconnectLiveSession(liveGameId, liveReconnectToken);
            } catch {
              // Keep local optimistic position if reconnect also fails.
            }
          }
        }
      };

      liveCommitQueueRef.current = liveCommitQueueRef.current.then(runCommit, runCommit);
      await liveCommitQueueRef.current;
    },
    [applyLiveGameState, applyLiveSnapshot, liveGameId, liveReconnectToken, liveSyncState, reconnectLiveSession]
  );

  const makeMove = useCallback(
    (input: { from: Square; to: Square; promotion?: "q" | "r" | "b" | "n" }, byBot = false): boolean => {
      const game = gameRef.current;
      const expectedFenBefore = game.fen();
      const expectedPlyBefore = game.history().length;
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
        setPremove(null);
        refreshState();
        const committedUci = `${result.from}${result.to}${result.promotion ?? ""}`;
        void commitMoveToLive({
          moveUci: committedUci,
          expectedPlyBefore,
          expectedFenBefore
        });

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
    [commitMoveToLive, refreshState]
  );

  const handleSquareSelection = useCallback(
    (square: string) => {
      if (!authUser || isReplaying || isReviewMode || analysisPly || forcedResult) {
        return;
      }
      if (!isLiveReady) {
        setError("Connexion de partie en cours... attends 1 seconde.");
        return;
      }

      const sq = square as Square;
      const game = gameRef.current;
      const isPlayerTurn = game.turn() === playerSide && !botThinking;
      const sourceFen = isPlayerTurn ? game.fen() : createFenWithTurn(game.fen(), playerSide);
      const replay = new Chess(sourceFen);

      const directTarget = targetHints.find((hint) => hint.to === sq);
      if (selectedSquare && directTarget) {
        const selectedPiece = replay.get(selectedSquare);
        const isPromotion =
          selectedPiece?.type === "p" &&
          ((playerSide === "w" && selectedSquare[1] === "7" && sq[1] === "8") ||
            (playerSide === "b" && selectedSquare[1] === "2" && sq[1] === "1"));

        if (isPromotion) {
          setPromotion({ from: selectedSquare, to: sq, color: playerSide });
        } else if (isPlayerTurn) {
          makeMove({ from: selectedSquare, to: sq });
        } else {
          setPremove({ from: selectedSquare, to: sq });
          setSelectedSquare(null);
          setTargetHints([]);
        }
        return;
      }

      if (selectedSquare === sq) {
        setSelectedSquare(null);
        setTargetHints([]);
        return;
      }

      const piece = replay.get(sq);
      if (!piece || piece.color !== playerSide) {
        setSelectedSquare(null);
        setTargetHints([]);
        return;
      }

      const legal = replay.moves({ square: sq, verbose: true });
      setSelectedSquare(sq);
      setTargetHints(
        legal.map((move) => ({
          to: move.to,
          capture: Boolean(move.captured) || move.flags.includes("e") || move.flags.includes("c")
        }))
      );
    },
    [analysisPly, authUser, botThinking, forcedResult, isLiveReady, isReplaying, isReviewMode, makeMove, playerSide, selectedSquare, targetHints]
  );

  const handlePlayerDrop = useCallback(
    (sourceSquare: string, targetSquare: string, piece: string) => {
      if (!authUser || isReplaying || isReviewMode || analysisPly || forcedResult) {
        return false;
      }
      if (!isLiveReady) {
        setError("Connexion de partie en cours... attends 1 seconde.");
        return false;
      }

      const from = sourceSquare as Square;
      const to = targetSquare as Square;
      const playerPawn = playerSide === "w" ? "wP" : "bP";
      const isPromotion = piece === playerPawn && ((playerSide === "w" && from[1] === "7" && to[1] === "8") || (playerSide === "b" && from[1] === "2" && to[1] === "1"));
      const isPlayerTurn = gameRef.current.turn() === playerSide && !botThinking;

      if (isPromotion) {
        if (isPlayerTurn) {
          setPromotion({ from, to, color: playerSide });
        } else {
          setPremove({ from, to, promotion: "q" });
        }
        return false;
      }

      if (isPlayerTurn) {
        return makeMove({ from, to });
      }

      const replay = new Chess(createFenWithTurn(gameRef.current.fen(), playerSide));
      const legal = replay.moves({ square: from, verbose: true }).some((move) => move.to === to);
      if (!legal) {
        return false;
      }
      setPremove({ from, to });
      setSelectedSquare(null);
      setTargetHints([]);
      return false;
    },
    [analysisPly, authUser, botThinking, forcedResult, isLiveReady, isReplaying, isReviewMode, makeMove, playerSide]
  );

  const saveFinishedGame = useCallback(
    async (analysisRows: MoveAnalysis[]) => {
      const game = gameRef.current;
      const result = getGameResultFromPlayerPerspective(game, currentPlayerColor, forcedResult);
      const payload = {
        result,
        botElo,
        playerColor: currentPlayerColor,
        opening,
        pgn: game.pgn(),
        moves: moves.map((move) => toUci(move)),
        analysis: analysisRows,
        timeControl
      };

      const response = await fetchJson<{ profile: ProfileResponse }>("/api/games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      setProfile(response.profile);
      await loadHistory();
    },
    [botElo, currentPlayerColor, forcedResult, loadHistory, moves, opening, timeControl]
  );

  const runPostGameAnalysis = useCallback(async () => {
    if (finalizedRef.current) {
      return;
    }
    finalizedRef.current = true;

    const currentMoves = gameRef.current.history({ verbose: true });
    setLastReplayMoves(currentMoves.map((move) => toUci(move)));

    const result = getGameResultFromPlayerPerspective(gameRef.current, currentPlayerColor, forcedResult);
    setGameResult(result);
    // Repart d'un etat propre pour les overlays de fin de partie.
    setShowInsights(false);
    setIsPostGameReviewLoading(false);
    setShowEndFx(true);

    if (!currentMoves.length) {
      await delay(END_GAME_FX_MS);
      if (!isMountedRef.current) {
        return;
      }
      setShowEndFx(false);
      setShowInsights(true);
      setInsightsView("summary");
      setActiveSection("play");
      return;
    }

    setAnalysisProgress({ done: 0, total: currentMoves.length });
    setAnalysisStage("quick");

    // Lance l'analyse en tache de fond sans afficher le recap avant la fin de l'animation.
    const analysisTask = (async (): Promise<{ ok: true } | { ok: false; error: unknown }> => {
      try {
        const resultRows = await analyzeGameStaged({
          moves: currentMoves,
          quickDepth: 8,
          quickMovetime: 80,
          deepDepth: 15,
          deepMovetime: 210,
          // Utilise l'ELO courant pour ajuster la severite des categories de coups.
          playerElo: profile?.currentElo ?? botElo,
          onProgress: (done, total) => setAnalysisProgress({ done, total }),
          onStage: (stage, rows) => {
            setAnalysis(rows);
            setAnalysisStage(stage);
          }
        });
        setAnalysis(resultRows.final);
        setActionableReport(buildActionableReport(resultRows.final));
        // Sauvegarde uniquement si connecte; le recap local reste disponible hors session.
        if (authUser) {
          await saveFinishedGame(resultRows.final);
        }
        return { ok: true };
      } catch (error) {
        return { ok: false, error };
      }
    })();

    await delay(END_GAME_FX_MS);
    if (!isMountedRef.current) {
      return;
    }
    setShowEndFx(false);
    setIsPostGameReviewLoading(true);
    const loaderStart = Date.now();

    const analysisResult = await analysisTask;
    if (!analysisResult.ok) {
      setError(analysisResult.error instanceof Error ? analysisResult.error.message : "Analyse post-partie indisponible.");
    }

    const loaderElapsed = Date.now() - loaderStart;
    if (loaderElapsed < POSTGAME_LOADER_MIN_MS) {
      await delay(POSTGAME_LOADER_MIN_MS - loaderElapsed);
    }
    if (!isMountedRef.current) {
      return;
    }
    setIsPostGameReviewLoading(false);
    setAnalysisProgress(null);
    setAnalysisStage("idle");
    setShowInsights(true);
    setInsightsView("summary");
    setActiveSection("play");
  }, [authUser, botElo, currentPlayerColor, forcedResult, profile?.currentElo, saveFinishedGame]);

  useEffect(() => {
    if ((gameRef.current.isGameOver() || forcedResult) && !isReviewMode) {
      void runPostGameAnalysis();
    }
  }, [fen, forcedResult, isReviewMode, runPostGameAnalysis]);

  // Keep the advantage bar reactive without slowing down the bot turn.
  useEffect(() => {
    if (!authUser || isReviewMode || analysisPly || forcedResult) {
      return;
    }
    if (!isLiveReady || botThinking || isReplaying || gameRef.current.turn() !== playerSide) {
      return;
    }

    let cancelled = false;
    const evalTimer = window.setTimeout(() => {
      void liveEvalStockfishClient
        .analyzePosition({
          fen: gameRef.current.fen(),
          depth: 6,
          movetime: 45,
          skillLevel: 12,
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
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(evalTimer);
    };
  }, [analysisPly, authUser, botThinking, fen, forcedResult, isLiveReady, isReplaying, isReviewMode, playerSide]);

  useEffect(() => {
    if (gameRef.current.isGameOver() || forcedResult || isUnlimitedTime) {
      return;
    }

    if (clockState.whiteMs <= 0 || clockState.blackMs <= 0) {
      const whiteTimedOut = clockState.whiteMs <= 0;
      const winnerSide: "w" | "b" = whiteTimedOut ? "b" : "w";
      const playerWon = winnerSide === playerSide;
      setForcedResult(playerWon ? "win" : "loss");
      setGameResult(playerWon ? "win" : "loss");
      setError(whiteTimedOut ? "Temps ecoule: les blancs ont perdu au temps." : "Temps ecoule: les noirs ont perdu au temps.");
      return;
    }
  }, [clockState.blackMs, clockState.whiteMs, forcedResult, isUnlimitedTime, playerSide]);

  useEffect(() => {
    const game = gameRef.current;
    if (!authUser || !isLiveReady || analysisPly || isReplaying || game.isGameOver() || game.turn() !== botSide || isReviewMode || forcedResult) {
      return;
    }
    const lockKey = `${game.fen()}|${game.history().length}|${botSide}`;
    if (botTurnLockRef.current.inFlight && botTurnLockRef.current.key === lockKey) {
      return;
    }
    botTurnLockRef.current = {
      key: lockKey,
      inFlight: true
    };

    let cancelled = false;
    botTurnIdRef.current += 1;
    const currentTurnId = botTurnIdRef.current;
    const config = getBotConfig(botElo);

    const playBotMove = async () => {
      try {
        const startedAt = performance.now();
        setBotThinking(true);
        liveEvalStockfishClient.stopCurrentSearch();

        if (ENGINE_DEBUG) {
          console.info("[BOT] start", {
            turnId: currentTurnId,
            fen: game.fen(),
            botElo,
            config
          });
        }

        const analysisPromise = liveEvalStockfishClient.analyzePosition({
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

        if (cancelled || gameRef.current.turn() !== botSide || currentTurnId !== botTurnIdRef.current) {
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
          liveEvalStockfishClient.stopCurrentSearch();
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

        if (fallback && gameRef.current.turn() === botSide) {
          makeMove({ from: fallback.from, to: fallback.to, promotion: fallbackPromotion }, true);
        } else {
          setError(err instanceof Error ? err.message : "Erreur IA.");
        }
      } finally {
        if (botTurnLockRef.current.key === lockKey) {
          botTurnLockRef.current = {
            key: null,
            inFlight: false
          };
        }
        if (isMountedRef.current) {
          setBotThinking(false);
        }
      }
    };

    void playBotMove();

    return () => {
      cancelled = true;
      if (botTurnLockRef.current.key === lockKey && !isMountedRef.current) {
        botTurnLockRef.current = {
          key: null,
          inFlight: false
        };
      }
    };
  }, [analysisPly, authUser, botElo, botSide, fen, forcedResult, isLiveReady, isReplaying, isReviewMode, makeMove]);

  useEffect(() => {
    if (!premove || !authUser || !isLiveReady || analysisPly || isReviewMode || botThinking || forcedResult || gameRef.current.turn() !== playerSide) {
      return;
    }

    const timeout = window.setTimeout(() => {
      const played = makeMove(premove);
      if (!played) {
        setPremove(null);
      }
    }, 40);

    return () => window.clearTimeout(timeout);
  }, [analysisPly, authUser, botThinking, forcedResult, isLiveReady, isReviewMode, makeMove, premove, fen, playerSide]);

  const handlePromotion = useCallback(
    (piece: "q" | "r" | "b" | "n") => {
      if (!promotion) {
        return;
      }
      if (!isLiveReady) {
        setError("Connexion de partie en cours... attends 1 seconde.");
        setPromotion(null);
        return;
      }
      makeMove({ from: promotion.from, to: promotion.to, promotion: piece });
      setPromotion(null);
    },
    [isLiveReady, makeMove, promotion]
  );

  const resetBoardState = useCallback(() => {
    liveCommitQueueRef.current = Promise.resolve();
    lastAcceptedSnapshotRef.current = { movesCount: 0, updatedAtMs: 0 };
    gameRef.current = new Chess();
    finalizedRef.current = false;
    setAnalysis([]);
    setActionableReport(null);
    setAnalysisProgress(null);
    setAnalysisStage("idle");
    setAnalysisPly(null);
    setAnalysisPreviewMode("played");
    setPromotion(null);
    setSelectedSquare(null);
    setTargetHints([]);
    setPremove(null);
    setIsReplaying(false);
    setShowInsights(false);
    setShowEndFx(false);
    setGameResult(null);
    setForcedResult(null);
    setReviewGame(null);
    setReviewPly(0);
    setLiveGameId(null);
    setLiveReconnectToken(null);
    setLiveSyncState("idle");
    setClockState(buildInitialClock(timeControl));
    setBestMoveCoach(null);
    setActiveSection("play");
    refreshState();
  }, [refreshState, timeControl]);

  const handleNewGame = useCallback(async () => {
    resetBoardState();
    playSound("start");
    try {
      await createLiveSession();
    } catch {
      setLiveSyncState("error");
    }
  }, [createLiveSession, resetBoardState]);

  const handleRestartCurrentGame = useCallback(async () => {
    resetBoardState();
    playSound("start");
    try {
      await createLiveSession();
    } catch {
      setLiveSyncState("error");
    }
  }, [createLiveSession, resetBoardState]);

  const handleCancelCurrentGame = useCallback(async () => {
    resetBoardState();
    setLastReplayMoves([]);
    setError(null);
    window.localStorage.removeItem(ACTIVE_GAME_KEY);
    try {
      await createLiveSession();
    } catch {
      setLiveSyncState("error");
    }
  }, [createLiveSession, resetBoardState]);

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
    setError(null);
    gameRef.current = new Chess();
    refreshState();

    try {
      for (let i = 0; i < lastReplayMoves.length; i += 1) {
        const parsed = parseUci(lastReplayMoves[i]);
        let applied = false;

        if (parsed) {
          try {
            gameRef.current.move(parsed);
            applied = true;
          } catch {
            applied = false;
          }
        }

        // Fallback for partially corrupted/stale UCI streams:
        // restore the exact position snapshot when available.
        if (!applied) {
          const analysisRow = analysis[i];
          if (analysisRow?.fenAfter) {
            try {
              gameRef.current.load(analysisRow.fenAfter);
              applied = true;
            } catch {
              applied = false;
            }
          }
        }

        if (!applied) {
          setError(`Replay interrompu au coup ${i + 1}: historique invalide.`);
          break;
        }

        refreshState();
        await delay(230);
      }
    } finally {
      setIsReplaying(false);
    }
  }, [analysis, botThinking, lastReplayMoves, refreshState, reviewGame]);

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
      setSettingsToast({
        id: Date.now(),
        tone: "success",
        message: "ELO mis a jour."
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de mettre a jour l'ELO.");
      setSettingsToast({
        id: Date.now(),
        tone: "error",
        message: "Erreur lors de la mise a jour de l'ELO."
      });
    }
  }, [eloInput]);

  const handleOpenGameConfig = useCallback(() => {
    setConfigColorDraft(preferredPlayerColor);
    setConfigPresetDraft(timeControl.preset);
    setConfigMinutesDraft(String(Math.max(1, Math.round(timeControl.initialMs / 60000))));
    setConfigIncrementDraft(String(Math.max(0, Math.round(timeControl.incrementMs / 1000))));
    setIsGameConfigOpen(true);
  }, [preferredPlayerColor, timeControl.incrementMs, timeControl.initialMs, timeControl.preset]);

  const handleCloseGameConfig = useCallback(() => {
    setIsGameConfigOpen(false);
  }, []);

  const handleResetGameConfigDraft = useCallback(() => {
    setConfigColorDraft("white");
    setConfigPresetDraft("unlimited");
    setConfigMinutesDraft("7");
    setConfigIncrementDraft("3");
  }, []);

  const handleApplyGameConfigDraft = useCallback(() => {
    let nextTimeControl: TimeControl;
    if (configPresetDraft === "custom") {
      const minutes = Number(configMinutesDraft);
      const incrementSeconds = Number(configIncrementDraft);
      if (!Number.isFinite(minutes) || !Number.isFinite(incrementSeconds) || minutes < 1 || incrementSeconds < 0) {
        setSettingsToast({
          id: Date.now(),
          tone: "error",
          message: "Erreur lors de la sauvegarde: temps personnalise invalide."
        });
        return;
      }

      nextTimeControl = sanitizeTimeControl({
        preset: "custom",
        initialMs: Math.round(minutes * 60_000),
        incrementMs: Math.round(incrementSeconds * 1000)
      });
    } else {
      nextTimeControl = TIME_CONTROL_PRESETS[configPresetDraft];
    }

    setPreferredPlayerColor(configColorDraft);
    setTimeControl(nextTimeControl);
    setClockState(buildInitialClock(nextTimeControl));
    pendingNextGameConfigRef.current = {
      playerColorPreference: configColorDraft,
      timeControl: nextTimeControl
    };
    setIsGameConfigOpen(false);
    setError(null);
    setSettingsToast({
      id: Date.now(),
      tone: "success",
      message: "Parametre enregistre."
    });
  }, [configColorDraft, configIncrementDraft, configMinutesDraft, configPresetDraft]);

  const handleOpenAnalysis = useCallback(() => {
    if (!scopedAnalysis.length && !analysisProgress) {
      setError("Analyse complete disponible apres la fin de partie.");
      return;
    }
    setShowInsights(true);
    setInsightsView("full");
  }, [analysisProgress, scopedAnalysis.length]);

  const handleOpenBoardReview = useCallback(async () => {
    setShowInsights(false);
    setInsightsView("summary");
    setBestMoveCoach(null);
    setError(null);
    setActiveSection("play");
    setIsPostGameReviewLoading(true);

    const targetPly =
      (reviewGame ? reviewGame.moves.length : 0) || analysisSource[analysisSource.length - 1]?.ply || moves.length;
    await delay(900);
    if (!isMountedRef.current) {
      return;
    }

    if (reviewGame) {
      setReviewPly(reviewGame.moves.length);
    }
    setAnalysisPly(targetPly > 0 ? targetPly : null);
    setAnalysisPreviewMode("played");
    setIsPostGameReviewLoading(false);
  }, [analysisSource, moves.length, reviewGame]);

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

    const sequence = activeSection === "play" ? analysisSource : scopedAnalysis;
    if (sequence.length) {
      const current = analysisPly ?? sequence[sequence.length - 1].ply;
      const currentIndex = sequence.findIndex((row) => row.ply >= current);
      const safeIndex = currentIndex >= 0 ? currentIndex : sequence.length - 1;
      const previousIndex = Math.max(0, safeIndex - 1);
      setAnalysisPreviewMode("played");
      setAnalysisPly(sequence[previousIndex]?.ply ?? null);
    }
  }, [activeSection, analysisPly, analysisSource, reviewGame, scopedAnalysis]);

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

    const sequence = activeSection === "play" ? analysisSource : scopedAnalysis;
    if (sequence.length) {
      const current = analysisPly ?? sequence[0].ply;
      const currentIndex = sequence.findIndex((row) => row.ply >= current);
      const safeIndex = currentIndex >= 0 ? currentIndex : 0;
      const nextIndex = Math.min(sequence.length - 1, safeIndex + 1);
      setAnalysisPreviewMode("played");
      setAnalysisPly(sequence[nextIndex]?.ply ?? null);
    }
  }, [activeSection, analysisPly, analysisSource, reviewGame, scopedAnalysis]);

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

    if (premove) {
      styles[premove.from] = { background: "rgba(168, 85, 247, 0.30)" };
      styles[premove.to] = { background: "rgba(168, 85, 247, 0.30)" };
    }

    return styles;
  }, [analysisPly, analysisPreviewMode, analysisSource, isReviewMode, moves, premove, reviewGame, reviewPly, selectedSquare, targetHints]);

  const totalGames = history.length;
  const wins = history.filter((game) => game.result === "win").length;
  const losses = history.filter((game) => game.result === "loss").length;
  const draws = history.filter((game) => game.result === "draw").length;
  const weeklyGames = useMemo(() => {
    const threshold = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return history.filter((entry) => new Date(entry.createdAt).getTime() >= threshold);
  }, [history]);
  const monthlyGames = useMemo(() => {
    const threshold = Date.now() - 30 * 24 * 60 * 60 * 1000;
    return history.filter((entry) => new Date(entry.createdAt).getTime() >= threshold);
  }, [history]);
  const recurringErrors = useMemo(() => {
    const counters: Record<string, number> = {
      opening: 0,
      tactique: 0,
      finale: 0,
      temps: 0
    };

    for (const game of history) {
      for (const row of game.analysis ?? []) {
        if (row.quality === "mistake" || row.quality === "blunder" || row.quality === "miss") {
          if (row.gamePhase === "opening") {
            counters.opening += 1;
          } else if (row.gamePhase === "endgame") {
            counters.finale += 1;
          } else {
            counters.tactique += 1;
          }
        }
      }
    }

    if (history.some((entry) => entry.result === "loss")) {
      counters.temps = Math.max(0, Math.round(losses * 0.3));
    }

    return Object.entries(counters)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
  }, [history, losses]);

  const selectedTimelinePly = useMemo(() => {
    const fallback = scopedAnalysis[0]?.ply ?? 1;
    const current = isReviewMode ? Math.max(reviewPly, 1) : Math.max(analysisPly ?? moves.length, 1);
    if (scopedAnalysis.some((row) => row.ply === current)) {
      return current;
    }
    const previous = [...scopedAnalysis].reverse().find((row) => row.ply <= current);
    return previous?.ply ?? fallback;
  }, [analysisPly, isReviewMode, moves.length, reviewPly, scopedAnalysis]);
  const selectedTimelinePlyAll = useMemo(() => {
    const fallback = analysisSource[0]?.ply ?? 1;
    const current = isReviewMode ? Math.max(reviewPly, 1) : Math.max(analysisPly ?? moves.length, 1);
    if (analysisSource.some((row) => row.ply === current)) {
      return current;
    }
    const previous = [...analysisSource].reverse().find((row) => row.ply <= current);
    return previous?.ply ?? fallback;
  }, [analysisPly, analysisSource, isReviewMode, moves.length, reviewPly]);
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
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }

      if (event.key === "Escape" && premove) {
        setPremove(null);
        return;
      }

      if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && (isReviewMode || analysisPly)) {
        event.preventDefault();
        if (event.key === "ArrowLeft") {
          handleReviewPrevious();
        } else {
          handleReviewNext();
        }
        return;
      }

      if (event.key.toLowerCase() === "u" && coachMode && !isReviewMode && !analysisPly) {
        event.preventDefault();
        const game = gameRef.current;
        if (!game.history().length || botThinking) {
          return;
        }
        game.undo();
        if (game.turn() === botSide && game.history().length) {
          game.undo();
        }
        setAnalysis([]);
        setAnalysisPly(null);
        setAnalysisPreviewMode("played");
        setPremove(null);
        finalizedRef.current = false;
        setForcedResult(null);
        setGameResult(null);
        refreshState();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [analysisPly, botSide, botThinking, coachMode, handleReviewNext, handleReviewPrevious, isReviewMode, premove, refreshState]);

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
          <AuthPanel
            authMode={authMode}
            authForm={authForm}
            onAuthFormChange={setAuthForm}
            onSubmit={handleAuthSubmit}
            onToggleMode={() => setAuthMode((mode) => (mode === "login" ? "register" : "login"))}
          />
        ) : (
          <>
            {isPlaySection ? (
              <PlaySection
                timeControl={timeControl}
                clockState={clockState}
                formatClock={formatClock}
                formatTimeControlBadge={formatTimeControlBadge}
                networkClassName={networkClassName}
                networkLabel={networkLabel}
                networkLatencyMs={networkQuality.latencyMs}
                networkJitterMs={networkQuality.jitterMs}
                coachMode={coachMode}
                premove={premove}
                capturedByBlack={capturedState.byBlack}
                blackAdvantage={capturedState.blackAdvantage}
                capturedByWhite={capturedState.byWhite}
                whiteAdvantage={capturedState.whiteAdvantage}
                boardStageRef={boardStageRef}
                boardSize={boardSize}
                onToggleFocusByDoubleClick={(event) => {
                  const target = event.target as HTMLElement;
                  if (target.tagName.toLowerCase() === "img") {
                    return;
                  }
                  setIsFocusMode((value) => !value);
                }}
                ChessboardComponent={Chessboard}
                displayFen={displayFen}
                onPieceDrop={handlePlayerDrop}
                onSquareClick={isReviewMode || Boolean(analysisPly) || !isLiveReady ? undefined : handleSquareSelection}
                boardOrientation={currentPlayerColor}
                customSquareStyles={squareStyles}
                arePiecesDraggable={!isReviewMode && !analysisPly && isLiveReady && !botThinking && !gameRef.current.isGameOver() && !isReplaying}
                displayEvalCp={displayEvalCp}
                showReview={isReviewMode || Boolean(analysisPly)}
                onReviewPrevious={handleReviewPrevious}
                onReviewNext={handleReviewNext}
                reviewAnalysis={analysisSource}
                reviewPlayerSide={analysisPlayerSide}
                selectedTimelinePly={selectedTimelinePlyAll}
                onSelectTimelinePly={handleTimelineSelect}
                onShowBestMove={handleShowBestMove}
                bestMoveCoach={bestMoveCoach}
                onCloseBestMoveCoach={() => setBestMoveCoach(null)}
              />
            ) : (
              <div
                className={clsx(
                  "section-stack",
                  activeSection === "games" && "section-stack-games",
                  (activeSection === "settings" || activeSection === "account") && "section-stack-settings"
                )}
              >
                {activeSection === "analysis" && (
                  <AnalysisSection
                    analysisProgress={analysisProgress}
                    analysisStage={analysisStage}
                    analysisScope={analysisScope}
                    onToggleAnalysisScope={() => setAnalysisScope((value) => (value === "player" ? "all" : "player"))}
                    scopedAnalysis={scopedAnalysis}
                    selectedTimelinePly={selectedTimelinePly}
                    onSelectTimelinePly={handleTimelineSelect}
                    onShowBestMove={handleShowBestMove}
                    onReviewPrevious={handleReviewPrevious}
                    onReviewNext={handleReviewNext}
                    onReplay={handleReplay}
                    isReviewMode={isReviewMode}
                    onCloseReview={handleCloseReview}
                    displaySanMoves={displaySanMoves}
                    actionableReport={actionableReport}
                  />
                )}

                {activeSection === "games" && (
                  <GamesSection history={history} isResettingHistory={isResettingHistory} onResetHistory={handleResetHistory} onOpenReviewGame={handleOpenReviewGame} />
                )}

                {activeSection === "stats" && (
                  <StatsSection
                    totalGames={totalGames}
                    wins={wins}
                    losses={losses}
                    draws={draws}
                    weeklyGamesCount={weeklyGames.length}
                    monthlyGamesCount={monthlyGames.length}
                    recurringErrors={recurringErrors}
                  />
                )}

                {activeSection === "settings" && (
                  <GameSettingsSection
                    preferredColorLabel={preferredColorLabel}
                    activeColorLabel={activeColorLabel}
                    timeControlDisplay={formatTimeControlDisplay(timeControl)}
                    isGameConfigOpen={isGameConfigOpen}
                    configColorDraft={configColorDraft}
                    configPresetDraft={configPresetDraft}
                    configMinutesDraft={configMinutesDraft}
                    configIncrementDraft={configIncrementDraft}
                    onLaunchGame={handleNewGame}
                    onOpenConfig={handleOpenGameConfig}
                    onCloseConfig={handleCloseGameConfig}
                    onResetDraft={handleResetGameConfigDraft}
                    onApplyDraft={handleApplyGameConfigDraft}
                    onConfigColorChange={setConfigColorDraft}
                    onConfigPresetChange={setConfigPresetDraft}
                    onConfigMinutesChange={setConfigMinutesDraft}
                    onConfigIncrementChange={setConfigIncrementDraft}
                  />
                )}

                {activeSection === "account" && (
                  <AccountSection
                    profile={profile}
                    botElo={botElo}
                    liveSyncState={liveSyncState}
                    networkLabel={networkLabel}
                    networkLatencyMs={networkQuality.latencyMs}
                    eloInput={eloInput}
                    onEloInputChange={setEloInput}
                    onApplyElo={handleSetInitialElo}
                    onOpenAnalysis={handleOpenAnalysis}
                    analysisScopeLabel={analysisScope === "player" ? "Mes coups" : "Tous les coups"}
                    onToggleAnalysisScope={() => setAnalysisScope((value) => (value === "player" ? "all" : "player"))}
                    isSoundOn={isSoundOn}
                    onToggleSound={() => setIsSoundOn((value) => !value)}
                    isDark={isDark}
                    onToggleTheme={() => setIsDark((value) => !value)}
                    coachMode={coachMode}
                    onToggleCoachMode={() => setCoachMode((value) => !value)}
                    authUser={authUser}
                    onLogout={handleLogout}
                  />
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

      <SettingsToast toast={settingsToast} />

      <GameEndEffects visible={showEndFx} result={gameResult} />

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
        onOpenBoardReview={handleOpenBoardReview}
      />

      <PostGameReviewLoader open={isPostGameReviewLoading} />

      <PromotionDialog open={Boolean(promotion)} color={promotion?.color ?? "w"} onSelect={handlePromotion} onClose={() => setPromotion(null)} />
    </main>
  );
}

