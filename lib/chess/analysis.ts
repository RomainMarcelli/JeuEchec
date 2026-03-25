import { Chess, Move, Square } from "chess.js";
import { analysisStockfishClient } from "@/lib/stockfish/client";
import { classifyMove, isSevereMistake, qualityLabel, tacticalThemeLabel } from "@/lib/chess/classification";
import { buildBookPlySet } from "@/lib/openings";
import { GamePhase, MoveAnalysis, TacticalTheme } from "@/lib/types";

// Configuration contract for post-game analysis.
interface AnalyzeGameParams {
  moves: Move[];
  depth?: number;
  movetime?: number;
  playerElo?: number;
  onProgress?: (done: number, total: number) => void;
}

interface AnalyzeGameStagedParams {
  moves: Move[];
  quickDepth?: number;
  quickMovetime?: number;
  deepDepth?: number;
  deepMovetime?: number;
  playerElo?: number;
  onProgress?: (done: number, total: number) => void;
  onStage?: (stage: "quick" | "deep", rows: MoveAnalysis[]) => void;
}

interface AnalyzeMoveInput {
  move: Move;
  index: number;
  fenBefore: string;
  fenAfter: string;
  side: "w" | "b";
  depth: number;
  movetime: number;
  playerElo?: number;
  isBookMove?: boolean;
}

interface ThreatInfo {
  description: string;
  kind: "mate" | "capture" | "check" | "initiative";
  san?: string;
  captured?: string;
}

function toUci(move: Move): string {
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}

function asWhitePerspective(value: number, side: "w" | "b"): number {
  return side === "w" ? value : -value;
}

type UciMove = {
  from: string;
  to: string;
  promotion?: "q" | "r" | "b" | "n";
};

const PIECE_VALUE: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0
};

const PIECE_NAME_FR: Record<string, string> = {
  p: "pion",
  n: "cavalier",
  b: "fou",
  r: "tour",
  q: "dame",
  k: "roi"
};

const MINOR_START_SQUARES = new Set(["b1", "g1", "c1", "f1", "b8", "g8", "c8", "f8"]);

function parseUci(uci: string): UciMove | null {
  if (!uci || uci.length < 4) {
    return null;
  }
  const promotion = uci[4];
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: promotion && ["q", "r", "b", "n"].includes(promotion) ? (promotion as "q" | "r" | "b" | "n") : undefined
  };
}

function normalizeEval(scoreCp: number, mate: number | null): number {
  if (mate === null) {
    return scoreCp;
  }
  const sign = mate > 0 ? 1 : -1;
  return sign * (10000 - Math.min(Math.abs(mate), 50) * 100);
}

function buildSuggestion(bestMoveUci: string, pv: string[]): string {
  if (!bestMoveUci) {
    return "Aucune suggestion disponible.";
  }
  const line = pv.slice(0, 5).join(" ");
  if (!line) {
    return `Considere ${bestMoveUci} dans cette position.`;
  }
  return `Ligne recommandee: ${line}`;
}

function gamePhaseFromFen(fen: string, ply: number): GamePhase {
  const board = fen.split(" ")[0] ?? "";
  const pieces = board.replace(/\//g, "").replace(/[1-8]/g, "");
  const nonPawnMaterial = [...pieces].filter((piece) => /[nbrqNBRQ]/.test(piece)).length;

  if (nonPawnMaterial <= 8) {
    return "endgame";
  }
  if (ply <= 20) {
    return "opening";
  }
  return "middlegame";
}

function pieceValue(piece?: string | null): number {
  if (!piece) {
    return 0;
  }
  return PIECE_VALUE[piece] ?? 0;
}

function createMoverView(fenAfter: string, side: "w" | "b"): Chess | null {
  const parts = fenAfter.split(" ");
  if (parts.length < 2) {
    return null;
  }
  parts[1] = side;
  try {
    return new Chess(parts.join(" "));
  } catch {
    return null;
  }
}

function lineTacticFromSquare(fenAfter: string, fromSquare: string, side: "w" | "b"): TacticalTheme[] {
  const view = createMoverView(fenAfter, side);
  if (!view) {
    return [];
  }
  const piece = view.get(fromSquare as Square);
  if (!piece || !["b", "r", "q"].includes(piece.type)) {
    return [];
  }

  const directions: Array<[number, number]> = [];
  if (piece.type === "b" || piece.type === "q") {
    directions.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
  }
  if (piece.type === "r" || piece.type === "q") {
    directions.push([1, 0], [-1, 0], [0, 1], [0, -1]);
  }

  const file = fromSquare.charCodeAt(0) - 97;
  const rank = Number(fromSquare[1]) - 1;
  const found = new Set<TacticalTheme>();

  for (const [df, dr] of directions) {
    let f = file + df;
    let r = rank + dr;
    let first: { type: string; color: "w" | "b" } | null = null;

    while (f >= 0 && f < 8 && r >= 0 && r < 8) {
      const sq = `${String.fromCharCode(97 + f)}${r + 1}` as Square;
      const cell = view.get(sq);
      if (cell) {
        if (!first) {
          first = cell;
        } else {
          if (first.color !== side && cell.color !== side) {
            if (cell.type === "k") {
              found.add("pin");
            } else if (pieceValue(cell.type) > pieceValue(first.type)) {
              found.add("skewer");
            }
          }
          break;
        }
      }
      f += df;
      r += dr;
    }
  }

  return [...found];
}

function detectConcreteThreat(fenAfterPlayed: string): ThreatInfo | null {
  let game: Chess;
  try {
    game = new Chess(fenAfterPlayed);
  } catch {
    return null;
  }
  const replies = game.moves({ verbose: true });

  const mateThreat = replies.find((reply) => reply.san.includes("#"));
  if (mateThreat) {
    return {
      kind: "mate",
      description: `l'adversaire declenche une attaque gagnante avec ${mateThreat.san}`,
      san: mateThreat.san
    };
  }

  const strongestCapture = replies
    .filter((reply) => Boolean(reply.captured))
    .sort((a, b) => (pieceValue(b.captured) ?? 0) - (pieceValue(a.captured) ?? 0))[0];

  if (strongestCapture?.captured) {
    const capturedName = PIECE_NAME_FR[strongestCapture.captured] ?? "piece";
    const capturedValue = pieceValue(strongestCapture.captured);

    if (capturedValue >= 3) {
      return {
        kind: "capture",
        description: `l'adversaire peut gagner ton ${capturedName} avec ${strongestCapture.san}`,
        san: strongestCapture.san,
        captured: strongestCapture.captured
      };
    }
  }

  const forcingCheck = replies.find((reply) => reply.san.includes("+"));
  if (forcingCheck) {
    return {
      kind: "check",
      description: `l'adversaire prend l'initiative par ${forcingCheck.san}`,
      san: forcingCheck.san
    };
  }

  if (replies.length >= 28) {
    return {
      kind: "initiative",
      description: "l'adversaire gagne trop de libertes pour activer ses pieces"
    };
  }

  return null;
}

function detectMoveThemes(fenBefore: string, fenAfter: string, moveUci: string, side: "w" | "b", delta: number): TacticalTheme[] {
  const parsed = parseUci(moveUci);
  if (!parsed) {
    return [];
  }

  const themes = new Set<TacticalTheme>();

  let gameAfter: Chess;
  try {
    gameAfter = new Chess(fenAfter);
  } catch {
    return [];
  }

  if (gameAfter.isCheck()) {
    themes.add("exposed_king");
  }

  const moverView = createMoverView(fenAfter, side);
  if (moverView) {
    const captureOptions = moverView
      .moves({ square: parsed.to as Square, verbose: true })
      .filter((candidate) => Boolean(candidate.captured))
      .sort((a, b) => pieceValue(b.captured) - pieceValue(a.captured));

    if (captureOptions.filter((candidate) => pieceValue(candidate.captured) >= 3).length >= 2) {
      themes.add("fork");
    }

    for (const lineTheme of lineTacticFromSquare(fenAfter, parsed.to, side)) {
      themes.add(lineTheme);
    }
  }

  const threat = detectConcreteThreat(fenAfter);
  if (threat?.kind === "capture") {
    themes.add("hanging_piece");
  }

  if (delta >= 260) {
    themes.add("overload");
  }

  // Opening-phase structural mistakes usually map to overload on key defenders.
  if (gamePhaseFromFen(fenBefore, 8) === "opening" && delta >= 160 && themes.size === 0) {
    themes.add("overload");
  }

  return [...themes];
}

function describeMoveTheme(fenBefore: string, moveUci: string): string {
  const parsed = parseUci(moveUci);
  if (!parsed) {
    return "ameliore la coordination de tes pieces";
  }

  let game: Chess;
  try {
    game = new Chess(fenBefore);
  } catch {
    return "ameliore la coordination de tes pieces";
  }

  const move = game.move(parsed);
  if (!move) {
    return "ameliore la coordination de tes pieces";
  }

  const isCastle = move.flags.includes("k") || move.flags.includes("q");
  const isCheck = game.isCheck();
  const isMate = game.isCheckmate();
  const captured = move.captured ? PIECE_NAME_FR[move.captured] ?? "piece" : null;
  const capturedValue = move.captured ? pieceValue(move.captured) : 0;
  const isPromotion = Boolean(move.promotion);
  const movedPiece = PIECE_NAME_FR[move.piece] ?? "piece";
  const toCenter = ["d4", "e4", "d5", "e5"].includes(move.to);
  const isMinorDevelopment = ["n", "b"].includes(move.piece) && MINOR_START_SQUARES.has(move.from);

  if (isMate) {
    return "force une sequence de mat immediate";
  }
  if (isCastle) {
    return "met ton roi en securite et connecte tes tours";
  }
  if (isPromotion) {
    return "convertit ton pion passe en avantage materiel decisif";
  }
  if (isCheck && captured && capturedValue >= 3) {
    return `combine echec et gain de ${captured}`;
  }
  if (isCheck) {
    return "prend l'initiative en imposant une defense forcee au roi adverse";
  }
  if (captured && capturedValue >= 5) {
    return `gagne une ${captured} et simplifie dans une finale favorable`;
  }
  if (captured) {
    return `gagne du materiel en capturant un ${captured}`;
  }
  if (move.piece === "p" && toCenter) {
    return "renforce le centre et ouvre des lignes pour tes pieces";
  }
  if (isMinorDevelopment) {
    return `developpe le ${movedPiece} vers une case active`;
  }
  if (move.piece === "r" || move.piece === "q") {
    return `active la ${movedPiece} et augmente la pression sur la position adverse`;
  }
  return "ameliore la coordination de tes pieces et ton plan positionnel";
}

function buildExplainer(move: MoveAnalysis): string {
  const bestMoveText = move.bestMoveUci ? `Le coup recommande est ${formatBestMoveUci(move.bestMoveUci)}.` : "";
  const threat = detectConcreteThreat(move.fenAfter);
  const themed = move.themes?.map((theme) => tacticalThemeLabel(theme)).join(", ") ?? "";

  if (move.quality === "best") {
    return "Parfait: tu as joue le meilleur coup de la position. Tu gardes le controle du plan.";
  }
  if (move.quality === "brilliant") {
    return `${bestMoveText} Coup brillant: tu trouves une ressource tactique difficile et forces l'adversaire a defendre.`.trim();
  }
  if (move.quality === "book") {
    return "Coup theorique: cette suite fait partie des lignes d'ouverture reconnues.";
  }
  if (move.quality === "great") {
    return `${bestMoveText} Tres bon coup: choix tres precis qui garde toute la pression et limite fortement les reponses adverses.`.trim();
  }
  if (move.quality === "excellent") {
    return `${bestMoveText} Excellent coup: meme sans etre unique, il conserve un avantage clair et des pieces actives.`.trim();
  }
  if (move.quality === "good") {
    if (themed) {
      return `${bestMoveText} Bon coup, mais tu pouvais obtenir plus avec un plan autour de ${themed.toLowerCase()}.`.trim();
    }
    return `${bestMoveText} Bon coup pratique: ta position reste saine, mais tu rates une suite plus precise.`.trim();
  }
  if (move.quality === "inaccuracy") {
    if (threat) {
      return `${bestMoveText} Imprecision: apres ton coup, ${threat.description}. Tu pouvais eviter cette pression.`.trim();
    }
    return `${bestMoveText} Imprecision: ton coup est jouable, mais il laisse l'adversaire revenir dans la partie.`.trim();
  }
  if (move.quality === "mistake") {
    if (threat) {
      return `${bestMoveText} Erreur: ${threat.description}. Le meilleur coup gardait ta structure solide et limitait le contre-jeu.`.trim();
    }
    return `${bestMoveText} Erreur strategique: tu cedes l'initiative et ouvres des faiblesses autour de ton roi ou de tes pieces.`.trim();
  }
  if (move.quality === "blunder") {
    if (threat) {
      return `${bestMoveText} Gaffe: ${threat.description}. C'est une perte immediate que tu pouvais prevenir.`.trim();
    }
    return `${bestMoveText} Gaffe: ce coup perd un avantage majeur et donne une sequence tactique simple a l'adversaire.`.trim();
  }

  return `${bestMoveText} Rate critique: ton coup laisse une suite forcante qui deteriore fortement ta position.`.trim();
}

async function analyzeSingleMove(input: AnalyzeMoveInput): Promise<MoveAnalysis> {
  const { move, index, fenBefore, fenAfter, side, depth, movetime, playerElo, isBookMove = false } = input;

  const best = await analysisStockfishClient.analyzePosition({
    fen: fenBefore,
    depth,
    movetime,
    multipv: 1,
    skillLevel: 20
  });

  const playedEvalRaw = await analysisStockfishClient.analyzePosition({
    fen: fenAfter,
    depth: Math.max(10, depth - 2),
    movetime: Math.max(150, movetime - 50),
    multipv: 1,
    skillLevel: 20
  });

  const bestEval = normalizeEval(best.scoreCp, best.mate);
  const playedEval = -normalizeEval(playedEvalRaw.scoreCp, playedEvalRaw.mate);
  const delta = Math.max(0, bestEval - playedEval);
  const moveUci = toUci(move);
  const classifiedQuality = classifyMove({
    delta,
    isBestMove: moveUci === best.bestMove,
    bestEval,
    playedEval,
    side,
    fenBefore,
    fenAfter,
    playerElo
  });
  // Marque explicitement les coups theoriques pour reproduire la categorie "Book".
  const quality = isBookMove ? "book" : classifiedQuality;

  const themes = detectMoveThemes(fenBefore, fenAfter, moveUci, side, delta);

  const row: MoveAnalysis = {
    ply: index + 1,
    side,
    moveSan: move.san,
    moveUci,
    bestMoveUci: best.bestMove,
    quality,
    bestEval,
    playedEval,
    evalWhite: asWhitePerspective(playedEval, side),
    delta,
    pv: best.pv,
    suggestion: buildSuggestion(best.bestMove, best.pv),
    fenBefore,
    fenAfter,
    gamePhase: gamePhaseFromFen(fenBefore, index + 1),
    themes
  };

  row.bestMoveReason = explainBestMoveChoice(row);
  row.explanation = buildExplainer(row);

  return row;
}

export async function analyzeGame({ moves, depth = 14, movetime = 260, playerElo, onProgress }: AnalyzeGameParams): Promise<MoveAnalysis[]> {
  const analysis: MoveAnalysis[] = [];
  const replay = new Chess();
  // Pre-calcule une seule fois les demi-coups de theorie depuis l'historique SAN.
  const bookPlies = buildBookPlySet(moves.map((move) => move.san));

  for (let i = 0; i < moves.length; i += 1) {
    const move = moves[i];
    const side = replay.turn();
    const fenBefore = replay.fen();

    replay.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion
    });

    const fenAfter = replay.fen();
    const row = await analyzeSingleMove({
      move,
      index: i,
      fenBefore,
      fenAfter,
      side,
      depth,
      movetime,
      playerElo,
      isBookMove: bookPlies.has(i + 1)
    });

    analysis.push(row);
    onProgress?.(i + 1, moves.length);
  }

  return analysis;
}

export async function analyzeGameStaged({
  moves,
  quickDepth = 8,
  quickMovetime = 90,
  deepDepth = 15,
  deepMovetime = 220,
  playerElo,
  onProgress,
  onStage
}: AnalyzeGameStagedParams): Promise<{ quick: MoveAnalysis[]; deep: MoveAnalysis[]; final: MoveAnalysis[] }> {
  const quick = await analyzeGame({
    moves,
    depth: quickDepth,
    movetime: quickMovetime,
    playerElo,
    onProgress: (done, total) => onProgress?.(Math.floor((done / total) * 0.6 * total), total)
  });

  onStage?.("quick", quick);

  // Conserve le meme masque "book" entre passe rapide et passe profonde.
  const bookPlies = buildBookPlySet(moves.map((move) => move.san));

  const deep = [...quick];
  const replay = new Chess();

  for (let i = 0; i < moves.length; i += 1) {
    const move = moves[i];
    const quickRow = quick[i];
    const requiresDeep = isSevereMistake(quickRow.quality) || i % 4 === 0;

    const side = replay.turn();
    const fenBefore = replay.fen();
    replay.move({ from: move.from, to: move.to, promotion: move.promotion });
    const fenAfter = replay.fen();

    if (requiresDeep) {
      deep[i] = await analyzeSingleMove({
        move,
        index: i,
        fenBefore,
        fenAfter,
        side,
        depth: deepDepth,
        movetime: deepMovetime,
        playerElo,
        isBookMove: bookPlies.has(i + 1)
      });
    }

    onProgress?.(Math.floor(moves.length * 0.6 + (i + 1) * 0.4), moves.length);
  }

  onStage?.("deep", deep);

  return {
    quick,
    deep,
    final: deep
  };
}

export function summarizeAnalysis(analysis: MoveAnalysis[]): Record<string, number> {
  return analysis.reduce<Record<string, number>>((acc, move) => {
    const key = qualityLabel(move.quality);
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
}

export function formatBestMoveUci(bestMoveUci: string): string {
  if (!bestMoveUci || bestMoveUci.length < 4) {
    return "n/a";
  }
  const from = bestMoveUci.slice(0, 2);
  const to = bestMoveUci.slice(2, 4);
  const promotion = bestMoveUci[4];
  const promotionText = promotion ? `, promotion ${promotion.toUpperCase()}` : "";
  return `${from} -> ${to}${promotionText}`;
}

export function explainBestMoveChoice(move: MoveAnalysis): string {
  if (!move.bestMoveUci) {
    return "Le moteur ne renvoie pas de meilleur coup exploitable sur cette position.";
  }

  const bestMove = formatBestMoveUci(move.bestMoveUci);
  const strategicTheme = describeMoveTheme(move.fenBefore, move.bestMoveUci);
  const avoidedThreat = detectConcreteThreat(move.fenAfter);
  const tacticalTags = move.themes?.map((theme) => tacticalThemeLabel(theme)).join(", ");

  if (avoidedThreat && tacticalTags) {
    return `${bestMove} est fort car il ${strategicTheme}. Il traite aussi le theme ${tacticalTags.toLowerCase()} et evite que ${avoidedThreat.description}.`;
  }

  if (avoidedThreat) {
    return `${bestMove} est le meilleur coup car il ${strategicTheme}. Surtout, il evite que ${avoidedThreat.description}.`;
  }

  if (tacticalTags) {
    return `${bestMove} est le meilleur coup car il ${strategicTheme} et active des motifs comme ${tacticalTags.toLowerCase()}.`;
  }

  return `${bestMove} est le meilleur coup car il ${strategicTheme}, ce qui rend ton plan plus simple a jouer sur les prochains coups.`;
}

export function explainMoveInSimpleLanguage(move: MoveAnalysis): string {
  if (move.explanation) {
    return move.explanation;
  }
  return buildExplainer(move);
}

export function buildActionableReport(analysis: MoveAnalysis[]): {
  strengths: string[];
  priorities: string[];
  nextExercise: string;
} {
  const byQuality = summarizeAnalysis(analysis);
  const severe = analysis.filter((move) => isSevereMistake(move.quality));
  const tacticalErrors = severe.flatMap((move) => move.themes ?? []);
  const topThemes = [...new Set(tacticalErrors)].slice(0, 2);

  const strengths: string[] = [];
  if ((byQuality.Brillant ?? 0) > 0) {
    strengths.push("Tu trouves des ressources tactiques difficiles quand la position devient concrete.");
  }
  if ((byQuality["Meilleur coup"] ?? 0) + (byQuality["Tres bon coup"] ?? 0) + (byQuality.Excellent ?? 0) >= Math.max(4, Math.floor(analysis.length * 0.35))) {
    strengths.push("Tes coups de base sont solides: tu gardes souvent une structure saine.");
  }
  if (!strengths.length) {
    strengths.push("Ta progression est reguliere: tu stabilises les erreurs grossieres sur plusieurs sequences.");
  }

  const priorities: string[] = [];
  if (topThemes.length) {
    priorities.push(`Priorite tactique: travaille ${topThemes.map((theme) => tacticalThemeLabel(theme).toLowerCase()).join(" + ")}.`);
  }
  if (severe.length >= 2) {
    priorities.push("Avant chaque coup critique, force-toi a verifier la menace adverse la plus directe.");
  }
  if (!priorities.length) {
    priorities.push("Ameliore la precision en milieu de jeu sur les echanges de pieces mineures.");
  }

  const nextExercise = topThemes.includes("hanging_piece")
    ? "Exercice immediat: 10 puzzles " + '"pieces pendues"' + " en cadence 3 minutes."
    : "Exercice immediat: 10 puzzles de tactique mixte (fourchette, clouage, enfilade).";

  return {
    strengths,
    priorities,
    nextExercise
  };
}
