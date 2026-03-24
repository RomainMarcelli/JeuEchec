import { Chess, Move } from "chess.js";
import { stockfishClient } from "@/lib/stockfish/client";
import { classifyMove, normalizeEval, qualityLabel } from "@/lib/chess/classification";
import { MoveAnalysis } from "@/lib/types";

// Configuration contract for post-game analysis.
interface AnalyzeGameParams {
  moves: Move[];
  depth?: number;
  movetime?: number;
  onProgress?: (done: number, total: number) => void;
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

function buildSuggestion(bestMoveUci: string, pv: string[]): string {
  if (!bestMoveUci) {
    return "Aucune suggestion disponible.";
  }
  const line = pv.slice(0, 5).join(" ");
  if (!line) {
    return `Considerer ${bestMoveUci} dans cette position.`;
  }
  return `Ligne recommandee: ${line}`;
}

export async function analyzeGame({ moves, depth = 14, movetime = 260, onProgress }: AnalyzeGameParams): Promise<MoveAnalysis[]> {
  const analysis: MoveAnalysis[] = [];
  const replay = new Chess();

  for (let i = 0; i < moves.length; i += 1) {
    const move = moves[i];
    const side = replay.turn();
    const fenBefore = replay.fen();

    const best = await stockfishClient.analyzePosition({
      fen: fenBefore,
      depth,
      movetime,
      multipv: 1,
      skillLevel: 20
    });

    replay.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion
    });

    const fenAfter = replay.fen();
    const playedEvalRaw = await stockfishClient.analyzePosition({
      fen: fenAfter,
      depth: Math.max(10, depth - 2),
      movetime: Math.max(160, movetime - 60),
      multipv: 1,
      skillLevel: 20
    });

    const bestEval = normalizeEval(best.scoreCp, best.mate);
    const playedEval = -normalizeEval(playedEvalRaw.scoreCp, playedEvalRaw.mate);
    const delta = Math.max(0, bestEval - playedEval);
    const moveUci = toUci(move);
    const quality = classifyMove({
      delta,
      isBestMove: moveUci === best.bestMove,
      bestEval,
      playedEval,
      side,
      fenBefore,
      fenAfter
    });

    analysis.push({
      ply: i + 1,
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
      fenAfter
    });

    onProgress?.(i + 1, moves.length);
  }

  return analysis;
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
  const capturedValue = move.captured ? PIECE_VALUE[move.captured] ?? 0 : 0;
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

function detectConcreteThreat(fenAfterPlayed: string): string | null {
  let game: Chess;
  try {
    game = new Chess(fenAfterPlayed);
  } catch {
    return null;
  }
  const replies = game.moves({ verbose: true });

  const mateThreat = replies.find((reply) => reply.san.includes("#"));
  if (mateThreat) {
    return `l'adversaire obtient une attaque decisive (${mateThreat.san})`;
  }

  const strongestCapture = replies
    .filter((reply) => Boolean(reply.captured))
    .sort((a, b) => (PIECE_VALUE[b.captured ?? "p"] ?? 0) - (PIECE_VALUE[a.captured ?? "p"] ?? 0))[0];

  if (strongestCapture?.captured) {
    const capturedName = PIECE_NAME_FR[strongestCapture.captured] ?? "piece";
    const capturedValue = PIECE_VALUE[strongestCapture.captured] ?? 0;
    if (capturedValue >= 5) {
      return `l'adversaire peut gagner ta ${capturedName} immediatement (${strongestCapture.san})`;
    }
    if (capturedValue >= 3) {
      return `l'adversaire peut te reprendre une piece importante (${strongestCapture.san})`;
    }
  }

  const forcingCheck = replies.find((reply) => reply.san.includes("+"));
  if (forcingCheck) {
    return `l'adversaire declenche une attaque active sur ton roi (${forcingCheck.san})`;
  }

  return null;
}

export function explainBestMoveChoice(move: MoveAnalysis): string {
  if (!move.bestMoveUci) {
    return "Le moteur ne renvoie pas de meilleur coup exploitable sur cette position.";
  }

  const bestMove = formatBestMoveUci(move.bestMoveUci);
  const strategicTheme = describeMoveTheme(move.fenBefore, move.bestMoveUci);
  const avoidedThreat = detectConcreteThreat(move.fenAfter);

  if (avoidedThreat) {
    return `${bestMove} est le meilleur coup car il ${strategicTheme}. Surtout, il evite que ${avoidedThreat}.`;
  }

  return `${bestMove} est le meilleur coup car il ${strategicTheme}, ce qui rend ton plan plus simple a jouer sur les prochains coups.`;
}

export function explainMoveInSimpleLanguage(move: MoveAnalysis): string {
  const bestMoveText = move.bestMoveUci ? `Le meilleur coup etait ${formatBestMoveUci(move.bestMoveUci)}.` : "";
  const bestTheme = move.bestMoveUci ? describeMoveTheme(move.fenBefore, move.bestMoveUci) : "gardait de meilleures perspectives";
  const threat = detectConcreteThreat(move.fenAfter);

  if (move.quality === "best" || move.quality === "excellent") {
    return `Excellent choix: ton coup respecte le plan principal et maintient une position saine. ${bestMoveText}`.trim();
  }
  if (move.quality === "brilliant") {
    return `Coup brillant: tu trouves une ressource tactique difficile a voir qui force l'adversaire a subir le jeu. ${bestMoveText}`.trim();
  }

  if (move.quality === "good") {
    return `Bon coup pratique, mais la suite ideale ${bestTheme}. ${bestMoveText}`.trim();
  }

  if (move.quality === "inaccuracy") {
    if (threat) {
      return `Imprecision: ton coup relache la position et ${threat}. ${bestMoveText}`.trim();
    }
    return `Imprecision positionnelle: tu perds le fil du plan et l'adversaire peut reprendre l'initiative. ${bestMoveText}`.trim();
  }

  if (move.quality === "mistake") {
    if (threat) {
      return `Erreur serieuse: ${threat}. Le meilleur coup ${bestTheme}. ${bestMoveText}`.trim();
    }
    return `Erreur strategique: ton coup deteriorre la coordination de tes pieces et donne du contre-jeu direct. ${bestMoveText}`.trim();
  }

  if (threat) {
    return `Cette gaffe permet une punition immediate: ${threat}. ${bestMoveText}`.trim();
  }
  return `Cette gaffe perd une partie importante de la position (materiel, securite du roi ou initiative). ${bestMoveText}`.trim();
}
