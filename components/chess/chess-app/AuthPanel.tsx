"use client";

import { AuthFormState } from "@/components/chess/chess-app/helpers";

interface AuthPanelProps {
  authMode: "login" | "register";
  authForm: AuthFormState;
  onAuthFormChange: (next: AuthFormState) => void;
  onSubmit: () => void;
  onToggleMode: () => void;
}

export function AuthPanel({ authMode, authForm, onAuthFormChange, onSubmit, onToggleMode }: AuthPanelProps) {
  return (
    <div className="auth-card">
      <h2>{authMode === "login" ? "Connexion" : "Creation de compte"}</h2>
      <p>Connectez-vous pour sauvegarder parties, ELO et analyses.</p>
      {authMode === "register" && (
        <input
          className="auth-input"
          placeholder="Pseudo"
          value={authForm.username}
          onChange={(event) => onAuthFormChange({ ...authForm, username: event.target.value })}
        />
      )}
      <input
        className="auth-input"
        placeholder="Email"
        value={authForm.email}
        onChange={(event) => onAuthFormChange({ ...authForm, email: event.target.value })}
      />
      <input
        className="auth-input"
        placeholder="Mot de passe"
        type="password"
        value={authForm.password}
        onChange={(event) => onAuthFormChange({ ...authForm, password: event.target.value })}
      />
      <div className="auth-actions">
        <button type="button" className="action-btn rounded-xl px-3 py-2 text-sm font-semibold text-white" onClick={onSubmit}>
          {authMode === "login" ? "Se connecter" : "Creer le compte"}
        </button>
        <button type="button" className="ghost-btn rounded-xl px-3 py-2 text-sm" onClick={onToggleMode}>
          {authMode === "login" ? "Creer un compte" : "J'ai deja un compte"}
        </button>
      </div>
    </div>
  );
}

