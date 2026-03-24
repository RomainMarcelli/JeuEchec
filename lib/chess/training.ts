import { randomUUID } from "node:crypto";
import { MoveAnalysis, PuzzlePayload, StoredGame, TrainingPlanResponse, TacticalTheme } from "@/lib/types";

const RECURRING_ERROR_LIMIT = 4;

function moveCategory(row: MoveAnalysis): "opening" | "tactic" | "endgame" | "time" {
  if (row.gamePhase === "opening") {
    return "opening";
  }
  if (row.gamePhase === "endgame") {
    return "endgame";
  }
  return "tactic";
}

function isError(row: MoveAnalysis): boolean {
  return row.quality === "inaccuracy" || row.quality === "mistake" || row.quality === "blunder" || row.quality === "miss";
}

export function buildTrainingPlan(history: StoredGame[], currentElo: number): TrainingPlanResponse {
  const now = Date.now();
  const weekThreshold = now - 7 * 24 * 60 * 60 * 1000;
  const weeklyGames = history.filter((entry) => new Date(entry.createdAt).getTime() >= weekThreshold);

  const recurringCounter = new Map<string, number>();
  for (const game of weeklyGames) {
    for (const row of game.analysis) {
      if (!isError(row)) {
        continue;
      }
      recurringCounter.set(moveCategory(row), (recurringCounter.get(moveCategory(row)) ?? 0) + 1);
      for (const theme of row.themes ?? []) {
        recurringCounter.set(theme, (recurringCounter.get(theme) ?? 0) + 1);
      }
    }
  }

  const recurringErrors = [...recurringCounter.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, RECURRING_ERROR_LIMIT)
    .map(([label, count]) => ({ label, count }));

  const wins = weeklyGames.filter((entry) => entry.result === "win").length;
  const losses = weeklyGames.filter((entry) => entry.result === "loss").length;
  const draws = weeklyGames.filter((entry) => entry.result === "draw").length;

  const plan = [
    {
      id: "tactic-reset",
      category: "tactic" as const,
      title: "Bloc tactique quotidien",
      description: "15 minutes de puzzles axes sur tes erreurs recentes.",
      intensity: "high" as const
    },
    {
      id: "opening-quiz",
      category: "opening" as const,
      title: "Quiz d'ouverture",
      description: "Revision de 8 lignes de repertoire avec rappel actif.",
      intensity: "medium" as const
    },
    {
      id: "endgame-mini",
      category: "endgame" as const,
      title: "Mini-finales",
      description: "5 finales techniques (roi+pion, tour active, opposition).",
      intensity: "medium" as const
    }
  ];

  if (currentElo < 900) {
    plan.push({
      id: "vision-check",
      category: "tactic",
      title: "Check menaces avant coup",
      description: "Routine 3 questions avant chaque coup: echec, capture, menace.",
      intensity: "high"
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    weeklyTrend: {
      games: weeklyGames.length,
      wins,
      losses,
      draws,
      eloDelta: weeklyGames.length ? weeklyGames[0].eloAfter - weeklyGames[weeklyGames.length - 1].eloBefore : 0
    },
    recurringErrors,
    plan
  };
}

function puzzleThemes(row: MoveAnalysis): TacticalTheme[] {
  if (row.themes?.length) {
    return row.themes;
  }

  if (row.quality === "blunder" || row.quality === "miss") {
    return ["hanging_piece"];
  }

  if (row.quality === "mistake") {
    return ["overload"];
  }

  return ["fork"];
}

export function buildPuzzlesFromHistory(history: StoredGame[], cap = 80): PuzzlePayload[] {
  const puzzles: PuzzlePayload[] = [];

  for (const game of history) {
    for (const row of game.analysis) {
      if (!isError(row) || !row.bestMoveUci || !row.fenBefore) {
        continue;
      }

      puzzles.push({
        id: randomUUID(),
        sourceGameId: game.id,
        sourcePly: row.ply,
        fen: row.fenBefore,
        sideToMove: row.side,
        bestMoveUci: row.bestMoveUci,
        themes: puzzleThemes(row),
        nextReviewAt: new Date().toISOString(),
        intervalDays: 1,
        repetition: 0
      });

      if (puzzles.length >= cap) {
        return puzzles;
      }
    }
  }

  return puzzles;
}

export function updatePuzzleReviewSchedule(puzzle: PuzzlePayload, success: boolean): PuzzlePayload {
  const repetition = success ? puzzle.repetition + 1 : 0;
  const intervalDays = success ? Math.max(1, puzzle.intervalDays * 2) : 1;
  const nextReviewAt = new Date(Date.now() + intervalDays * 24 * 60 * 60 * 1000).toISOString();

  return {
    ...puzzle,
    repetition,
    intervalDays,
    nextReviewAt
  };
}
