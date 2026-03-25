"use client";

interface StatsSectionProps {
  totalGames: number;
  wins: number;
  losses: number;
  draws: number;
  weeklyGamesCount: number;
  monthlyGamesCount: number;
  recurringErrors: Array<[string, number]>;
}

export function StatsSection({
  totalGames,
  wins,
  losses,
  draws,
  weeklyGamesCount,
  monthlyGamesCount,
  recurringErrors
}: StatsSectionProps) {
  return (
    <>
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
          <div className="stat-card">
            <span>7 jours</span>
            <strong>{weeklyGamesCount}</strong>
          </div>
          <div className="stat-card">
            <span>30 jours</span>
            <strong>{monthlyGamesCount}</strong>
          </div>
        </div>
      </div>

      <div className="history-card">
        <div className="history-head">
          <h4>Erreurs recurrentes</h4>
        </div>
        <div className="settings-grid">
          {recurringErrors.map(([label, count]) => (
            <div key={label} className="settings-row">
              {label}: {count}
            </div>
          ))}
          {!recurringErrors.length && <div className="settings-row">Pas assez de donnees pour l&apos;instant.</div>}
        </div>
      </div>
    </>
  );
}

