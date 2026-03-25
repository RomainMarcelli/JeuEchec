"use client";

import clsx from "clsx";
import { type ReactNode } from "react";

export type AppSection = "play" | "analysis" | "games" | "stats" | "settings" | "account";

interface LeftSidebarProps {
  active: AppSection;
  collapsed: boolean;
  showGameActions: boolean;
  onSelect: (section: AppSection) => void;
  onToggleCollapse: () => void;
  onRestartGame: () => void;
  onCancelGame: () => void;
}

interface MenuItem {
  key: AppSection;
  label: string;
  icon: ReactNode;
}

const menuItems: MenuItem[] = [
  {
    key: "play",
    label: "Jouer",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden className="menu-icon-svg">
        <path
          d="M7 19c0-1.8 1.5-3.2 3.3-3.2h3.4c1.8 0 3.3 1.4 3.3 3.2v1H7v-1zm6.8-12.5a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0zm-7.1 7.1 1.7-5.4h3.5l2.2 2 1.2-2h2.5l-1.7 5.4h-2.8l-2.1-1.9-1.1 1.9H6.7z"
          fill="currentColor"
        />
      </svg>
    )
  },
  {
    key: "analysis",
    label: "Analyse",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden className="menu-icon-svg">
        <path d="M4 18h16v2H4v-2zm2-2V8h3v8H6zm5 0V4h3v12h-3zm5 0v-6h3v6h-3z" fill="currentColor" />
      </svg>
    )
  },
  {
    key: "games",
    label: "Parties",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden className="menu-icon-svg">
        <path d="M5 3h14a2 2 0 0 1 2 2v14l-4-2-3 2-4-2-3 2-4-2V5a2 2 0 0 1 2-2zm0 2v10.8l2 .9 3-2 4 2 3-2 2 .9V5H5z" fill="currentColor" />
      </svg>
    )
  },
  {
    key: "stats",
    label: "Statistiques",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden className="menu-icon-svg">
        <path d="M3 19h18v2H3v-2zm2-2V9h3v8H5zm5 0V5h3v12h-3zm5 0v-4h3v4h-3z" fill="currentColor" />
      </svg>
    )
  },
  {
    key: "settings",
    label: "Paramettre de jeu",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden className="menu-icon-svg">
        <path d="M19.4 13a7.9 7.9 0 0 0 .1-1 7.9 7.9 0 0 0-.1-1l2.1-1.6-2-3.5-2.5 1a7.9 7.9 0 0 0-1.7-1L13 2h-4l-.6 2.9a7.9 7.9 0 0 0-1.7 1l-2.5-1-2 3.5L4.3 11a7.9 7.9 0 0 0-.1 1 7.9 7.9 0 0 0 .1 1L2.2 14.6l2 3.5 2.5-1a7.9 7.9 0 0 0 1.7 1L9 22h4l.6-2.9a7.9 7.9 0 0 0 1.7-1l2.5 1 2-3.5-2.1-1.6zM11 15a3 3 0 1 1 0-6 3 3 0 0 1 0 6z" fill="currentColor" />
      </svg>
    )
  },
  {
    key: "account",
    label: "Compte",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden className="menu-icon-svg">
        <path
          fill="currentColor"
          d="M12 12a4.5 4.5 0 1 0-4.5-4.5A4.5 4.5 0 0 0 12 12zm0 2.2c-4 0-7.2 2-7.2 4.5V21h14.4v-2.3c0-2.5-3.2-4.5-7.2-4.5z"
        />
      </svg>
    )
  }
];

export function LeftSidebar({ active, collapsed, showGameActions, onSelect, onToggleCollapse, onRestartGame, onCancelGame }: LeftSidebarProps) {
  return (
    <aside className={clsx("left-sidebar panel", collapsed && "left-sidebar-collapsed")}>
      <div className="left-brand">
        <div className="left-brand-badge">EP</div>
        {!collapsed && (
          <div>
            <h1 className="left-brand-title">Echec Pro</h1>
            <p className="left-brand-sub">Premium Trainer</p>
          </div>
        )}
        <button type="button" className="ghost-btn sidebar-toggle" onClick={onToggleCollapse} aria-label="Plier ou deplier le menu">
          <svg viewBox="0 0 24 24" className="menu-icon-svg" aria-hidden>
            {collapsed ? (
              <path fill="currentColor" d="M9 6l6 6-6 6-1.4-1.4L12.2 12 7.6 7.4 9 6z" />
            ) : (
              <path fill="currentColor" d="M15 6l-6 6 6 6 1.4-1.4L11.8 12l4.6-4.6L15 6z" />
            )}
          </svg>
        </button>
      </div>

      <nav className="left-nav" aria-label="Navigation principale">
        {menuItems.map((item) => (
          <button
            key={item.key}
            type="button"
            className={clsx("left-nav-item", active === item.key && "left-nav-item-active", collapsed && "left-nav-item-collapsed")}
            onClick={() => onSelect(item.key)}
            title={item.label}
          >
            <span className="left-nav-icon">{item.icon}</span>
            {!collapsed && <span>{item.label}</span>}
          </button>
        ))}
      </nav>

      {!collapsed && showGameActions && (
        <div className="left-game-actions">
          <button type="button" className="ghost-btn left-game-action" onClick={onRestartGame}>
            Recommencer la partie
          </button>
          <button type="button" className="ghost-btn left-game-action left-game-action-danger" onClick={onCancelGame}>
            Annuler la partie
          </button>
        </div>
      )}
    </aside>
  );
}
