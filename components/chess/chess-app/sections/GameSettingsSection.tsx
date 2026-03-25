"use client";

import { ColorSelector, PlayerColorPreference } from "@/components/chess/settings/ColorSelector";
import { CustomTimePanel } from "@/components/chess/settings/CustomTimePanel";
import { TimeSelector } from "@/components/chess/settings/TimeSelector";
import { TimeControlPreset } from "@/lib/types";

interface GameSettingsSectionProps {
  preferredColorLabel: string;
  activeColorLabel: string;
  timeControlDisplay: string;
  isGameConfigOpen: boolean;
  configColorDraft: PlayerColorPreference;
  configPresetDraft: TimeControlPreset;
  configMinutesDraft: string;
  configIncrementDraft: string;
  onLaunchGame: () => void;
  onOpenConfig: () => void;
  onCloseConfig: () => void;
  onResetDraft: () => void;
  onApplyDraft: () => void;
  onConfigColorChange: (value: PlayerColorPreference) => void;
  onConfigPresetChange: (value: TimeControlPreset) => void;
  onConfigMinutesChange: (value: string) => void;
  onConfigIncrementChange: (value: string) => void;
}

export function GameSettingsSection({
  preferredColorLabel,
  activeColorLabel,
  timeControlDisplay,
  isGameConfigOpen,
  configColorDraft,
  configPresetDraft,
  configMinutesDraft,
  configIncrementDraft,
  onLaunchGame,
  onOpenConfig,
  onCloseConfig,
  onResetDraft,
  onApplyDraft,
  onConfigColorChange,
  onConfigPresetChange,
  onConfigMinutesChange,
  onConfigIncrementChange
}: GameSettingsSectionProps) {
  return (
    <>
      <div className="settings-card settings-card-hero game-settings-summary">
        <div className="game-settings-summary-head">
          <h4>Paramettre de jeu</h4>
          <p className="settings-lead">Regle ta prochaine partie en 2 clics, puis lance la partie.</p>
        </div>

        <div className="game-settings-resume-grid">
          <article className="game-settings-resume-card">
            <span>Couleur choisie</span>
            <strong data-testid="settings-player-color-value">{preferredColorLabel}</strong>
          </article>
          <article className="game-settings-resume-card">
            <span>Cadence</span>
            <strong>{timeControlDisplay}</strong>
          </article>
          <article className="game-settings-resume-card">
            <span>Couleur active</span>
            <strong>{activeColorLabel}</strong>
          </article>
        </div>

        <div className="game-settings-cta-row">
          <button type="button" className="ux-btn ux-btn-primary" onClick={onLaunchGame}>
            Lancer la partie
          </button>
          <button type="button" className="ux-btn ux-btn-secondary" onClick={onOpenConfig}>
            Modifier la configuration
          </button>
        </div>
      </div>

      <div className="settings-card game-settings-note">
        <div className="settings-row">Astuce: configure d&apos;abord la couleur et la cadence, puis lance la partie.</div>
      </div>

      {isGameConfigOpen && (
        <div className="settings-modal-backdrop" onClick={onCloseConfig} role="presentation">
          <section className="settings-modal panel" role="dialog" aria-modal="true" aria-label="Configuration de partie" onClick={(event) => event.stopPropagation()}>
            <header className="settings-modal-head">
              <h4>Configuration de partie</h4>
              <button type="button" className="ux-btn ux-btn-ghost" onClick={onCloseConfig}>
                Fermer
              </button>
            </header>

            <div className="settings-modal-body">
              <div className="settings-modal-section">
                <h5>1. Couleur</h5>
                <ColorSelector value={configColorDraft} onChange={onConfigColorChange} />
              </div>

              <div className="settings-modal-section">
                <h5>2. Cadence</h5>
                <TimeSelector value={configPresetDraft} onChange={onConfigPresetChange} />
              </div>

              <div className="settings-modal-section">
                <h5>3. Temps personnalise</h5>
                <CustomTimePanel
                  open={configPresetDraft === "custom"}
                  minutes={configMinutesDraft}
                  increment={configIncrementDraft}
                  onMinutesChange={onConfigMinutesChange}
                  onIncrementChange={onConfigIncrementChange}
                />
              </div>
            </div>

            <footer className="settings-modal-foot">
              <button type="button" className="ux-btn ux-btn-ghost" onClick={onResetDraft}>
                Reinitialiser
              </button>
              <button type="button" className="ux-btn ux-btn-secondary" onClick={onCloseConfig}>
                Annuler
              </button>
              <button type="button" className="ux-btn ux-btn-primary" onClick={onApplyDraft}>
                Enregistrer
              </button>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}

