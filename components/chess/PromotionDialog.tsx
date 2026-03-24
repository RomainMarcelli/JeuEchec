"use client";

const PIECES = [
  { value: "q", label: "Dame" },
  { value: "r", label: "Tour" },
  { value: "b", label: "Fou" },
  { value: "n", label: "Cavalier" }
] as const;

// Promotion modal isolated for better testability and keyboard upgrades later.
interface PromotionDialogProps {
  open: boolean;
  color: "w" | "b";
  onSelect: (piece: "q" | "r" | "b" | "n") => void;
  onClose: () => void;
}

export function PromotionDialog({ open, color, onClose, onSelect }: PromotionDialogProps) {
  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="panel w-full max-w-sm p-5">
        <div className="mb-2 text-lg font-semibold">Promotion</div>
        <p className="mb-4 text-sm text-[color:var(--text-soft)]">Choisir la piece pour le pion {color === "w" ? "blanc" : "noir"}.</p>
        <div className="grid grid-cols-2 gap-2">
          {PIECES.map((piece) => (
            <button
              key={piece.value}
              type="button"
              onClick={() => onSelect(piece.value)}
              className="rounded-xl border border-[color:var(--border)] bg-white/5 px-3 py-2 text-sm font-medium transition hover:border-[color:var(--accent)]"
            >
              {piece.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} className="mt-3 w-full rounded-xl border border-[color:var(--border)] px-3 py-2 text-sm">
          Annuler
        </button>
      </div>
    </div>
  );
}
