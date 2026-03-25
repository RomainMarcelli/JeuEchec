"use client";

import { StoredGame } from "@/lib/types";

interface GamesSectionProps {
  history: StoredGame[];
  isResettingHistory: boolean;
  onResetHistory: () => void;
  onOpenReviewGame: (game: StoredGame) => void;
}

export function GamesSection({ history, isResettingHistory, onResetHistory, onOpenReviewGame }: GamesSectionProps) {
  return (
    <div className="history-card history-card-page">
      <div className="history-head">
        <h4>Historique des parties</h4>
        <button type="button" className="ghost-btn rounded-xl px-2 py-1 text-xs" onClick={onResetHistory} disabled={isResettingHistory}>
          {isResettingHistory ? "Reset..." : "Reset"}
        </button>
      </div>
      <div className="history-list history-list-page">
        {history.map((entry) => (
          <button key={entry.id} type="button" className="history-item history-item-page" onClick={() => onOpenReviewGame(entry)}>
            <div className="history-item-head">
              <span
                className={[
                  "history-result",
                  entry.result === "win" ? "history-result-win" : "",
                  entry.result === "loss" ? "history-result-loss" : "",
                  entry.result === "draw" ? "history-result-draw" : ""
                ]
                  .filter(Boolean)
                  .join(" ")}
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
  );
}

