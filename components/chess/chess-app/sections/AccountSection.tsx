"use client";

import { AuthUser, ProfileResponse } from "@/lib/types";

interface AccountSectionProps {
  profile: ProfileResponse | null;
  botElo: number;
  liveSyncState: string;
  networkLabel: string;
  networkLatencyMs: number | null;
  eloInput: string;
  onEloInputChange: (value: string) => void;
  onApplyElo: () => void;
  onOpenAnalysis: () => void;
  analysisScopeLabel: string;
  onToggleAnalysisScope: () => void;
  isSoundOn: boolean;
  onToggleSound: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  coachMode: boolean;
  onToggleCoachMode: () => void;
  authUser: AuthUser | null;
  onLogout: () => void;
}

export function AccountSection({
  profile,
  botElo,
  liveSyncState,
  networkLabel,
  networkLatencyMs,
  eloInput,
  onEloInputChange,
  onApplyElo,
  onOpenAnalysis,
  analysisScopeLabel,
  onToggleAnalysisScope,
  isSoundOn,
  onToggleSound,
  isDark,
  onToggleTheme,
  coachMode,
  onToggleCoachMode,
  authUser,
  onLogout
}: AccountSectionProps) {
  return (
    <section className="account-wood">
      <header className="account-wood-hero">
        <div className="account-wood-hero-badge" aria-hidden>
          ♞
        </div>
        <div>
          <h3 className="account-wood-title">Mon Compte</h3>
          <p className="account-wood-subtitle">Atelier bois: profil joueur, niveau et preferences.</p>
        </div>
      </header>

      <div className="account-wood-grid">
        <article className="account-wood-card account-wood-card-metric">
          <span className="account-wood-metric-label">ELO joueur</span>
          <strong className="account-wood-metric-value">{profile?.currentElo ?? "..."}</strong>
        </article>
        <article className="account-wood-card account-wood-card-metric">
          <span className="account-wood-metric-label">ELO bot (auto)</span>
          <strong className="account-wood-metric-value">{botElo}</strong>
        </article>
        <article className="account-wood-card account-wood-card-metric">
          <span className="account-wood-metric-label">Sync live</span>
          <strong className="account-wood-metric-value account-wood-metric-value-small">{liveSyncState}</strong>
        </article>
        <article className="account-wood-card account-wood-card-metric">
          <span className="account-wood-metric-label">Reseau</span>
          <strong className="account-wood-metric-value account-wood-metric-value-small">
            {networkLabel}
            {networkLatencyMs !== null ? ` (${networkLatencyMs}ms)` : ""}
          </strong>
        </article>
      </div>

      <article className="account-wood-card account-wood-card-main">
        <div className="account-wood-section-head">
          <h4>Niveau joueur</h4>
          <span className="account-wood-chip">♜ Classement</span>
        </div>
        <div className="account-wood-elo-row">
          <label className="account-wood-input-wrap" htmlFor="initial-elo-input">
            <span>ELO de depart</span>
            <input
              id="initial-elo-input"
              type="number"
              min={600}
              max={2800}
              step={1}
              className="account-wood-input"
              value={eloInput}
              onChange={(event) => onEloInputChange(event.target.value)}
            />
          </label>
          <div className="account-wood-actions">
            <button type="button" className="account-wood-btn account-wood-btn-primary" onClick={onApplyElo}>
              Appliquer l&apos;ELO
            </button>
            <button type="button" className="account-wood-btn account-wood-btn-secondary" onClick={onOpenAnalysis}>
              Voir l&apos;analyse
            </button>
          </div>
        </div>
      </article>

      <article className="account-wood-card">
        <div className="account-wood-section-head">
          <h4>Preferences de jeu</h4>
          <span className="account-wood-chip">♝ Reglages</span>
        </div>
        <div className="account-wood-toggle-grid">
          <button type="button" className="account-wood-btn account-wood-btn-toggle" onClick={onToggleAnalysisScope}>
            <span>Scope analyse</span>
            <strong>{analysisScopeLabel}</strong>
          </button>
          <button type="button" className="account-wood-btn account-wood-btn-toggle" onClick={onToggleSound}>
            <span>Audio</span>
            <strong>{isSoundOn ? "ON" : "OFF"}</strong>
          </button>
          <button type="button" className="account-wood-btn account-wood-btn-toggle" onClick={onToggleTheme}>
            <span>Theme</span>
            <strong>{isDark ? "Sombre" : "Clair"}</strong>
          </button>
          <button type="button" className="account-wood-btn account-wood-btn-toggle" onClick={onToggleCoachMode}>
            <span>Coach live</span>
            <strong>{coachMode ? "ON" : "OFF"}</strong>
          </button>
        </div>
      </article>

      <article className="account-wood-card">
        <div className="account-wood-section-head">
          <h4>Session</h4>
          <span className="account-wood-chip">♛ Identite</span>
        </div>
        {authUser ? (
          <div className="account-wood-session">
            <div className="account-wood-session-row">
              <span>Pseudo</span>
              <strong>{authUser.username}</strong>
            </div>
            <div className="account-wood-session-row">
              <span>Email</span>
              <strong>{authUser.email}</strong>
            </div>
            <button type="button" className="account-wood-btn account-wood-btn-danger" onClick={onLogout}>
              Deconnexion
            </button>
          </div>
        ) : (
          <div className="account-wood-session">
            <div className="account-wood-session-row">
              <span>Statut</span>
              <strong>Non connecte</strong>
            </div>
          </div>
        )}
      </article>
    </section>
  );
}
