"use client";

interface PostGameReviewLoaderProps {
  open: boolean;
}

export function PostGameReviewLoader({ open }: PostGameReviewLoaderProps) {
  if (!open) {
    return null;
  }

  return (
    <div className="postgame-loader-backdrop" role="status" aria-live="polite" aria-label="Chargement de la review">
      <div className="postgame-loader-card">
        <div className="postgame-loader-board" aria-hidden>
          {Array.from({ length: 16 }).map((_, index) => (
            <span
              key={`cell-${index}`}
              className="postgame-loader-cell"
              style={{ animationDelay: `${(index % 4) * 0.08}s` }}
            />
          ))}
          {/* Utilise une echappement unicode pour eviter les problemes d'encodage Windows. */}
          <span className="postgame-loader-piece">{"\u265E"}</span>
        </div>
        <p className="postgame-loader-title">Analyse en cours</p>
        <p className="postgame-loader-subtitle">Preparation de la review et des recommandations...</p>
      </div>
    </div>
  );
}
