"use client";

interface CapturedPiecesProps {
  title: string;
  pieces: string[];
  score: number;
  capturedColor: "w" | "b";
}

const pieceIcons: Record<"w" | "b", Record<string, string>> = {
  w: {
    q: "\u2655",
    r: "\u2656",
    b: "\u2657",
    n: "\u2658",
    p: "\u2659"
  },
  b: {
    q: "\u265B",
    r: "\u265C",
    b: "\u265D",
    n: "\u265E",
    p: "\u265F"
  }
};

export function CapturedPieces({ title, pieces, score, capturedColor }: CapturedPiecesProps) {
  return (
    <div className="captured-row" aria-label={title}>
      <span className="captured-title">{title}</span>
      <div className="captured-pieces">
        {pieces.length ? (
          pieces.map((piece, index) => (
            <span key={`${title}-${piece}-${index}`} className="captured-chip" aria-hidden>
              {pieceIcons[capturedColor][piece] ?? "\u2022"}
            </span>
          ))
        ) : (
          <span className="captured-empty">Aucune</span>
        )}
      </div>
      <span className="captured-score">{score > 0 ? `+${score}` : ""}</span>
    </div>
  );
}
