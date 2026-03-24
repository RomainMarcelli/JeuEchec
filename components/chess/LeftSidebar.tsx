"use client";

import clsx from "clsx";
import { type ReactNode } from "react";

export type AppSection = "play" | "analysis" | "games" | "stats" | "settings";

interface LeftSidebarProps {
  active: AppSection;
  collapsed: boolean;
  onSelect: (section: AppSection) => void;
  onToggleCollapse: () => void;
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
        <path d="M8 4h8l2 4-2 3v8H8v-8L6 8l2-4zm2 2-1 2h6l-1-2h-4zm0 5v6h4v-6h-4z" fill="currentColor" />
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
    label: "Parametres",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden className="menu-icon-svg">
        <path d="M19.4 13a7.9 7.9 0 0 0 .1-1 7.9 7.9 0 0 0-.1-1l2.1-1.6-2-3.5-2.5 1a7.9 7.9 0 0 0-1.7-1L13 2h-4l-.6 2.9a7.9 7.9 0 0 0-1.7 1l-2.5-1-2 3.5L4.3 11a7.9 7.9 0 0 0-.1 1 7.9 7.9 0 0 0 .1 1L2.2 14.6l2 3.5 2.5-1a7.9 7.9 0 0 0 1.7 1L9 22h4l.6-2.9a7.9 7.9 0 0 0 1.7-1l2.5 1 2-3.5-2.1-1.6zM11 15a3 3 0 1 1 0-6 3 3 0 0 1 0 6z" fill="currentColor" />
      </svg>
    )
  }
];

export function LeftSidebar({ active, collapsed, onSelect, onToggleCollapse }: LeftSidebarProps) {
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
    </aside>
  );
}
