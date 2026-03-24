---
name: echec-ui-polish
description: Apply a premium UI redesign to Echec Pro while preserving gameplay behavior. Use when updating layout, typography, spacing, panel hierarchy, responsive breakpoints, fullscreen mode, or visual consistency.
---

# Echec UI Polish

Use this skill to improve visual quality without breaking chess mechanics.

## Execute UI Workflow

1. Identify interaction-critical areas first: board, move controls, status, analysis panel.
2. Update tokens in `app/globals.css` before touching component-level classes.
3. Adjust layout in `components/chess/ChessApp.tsx` with responsive first principles.
4. Keep contrast and readability high in both themes.
5. Validate desktop and mobile behavior after each major change.

## Quality Rules

- Keep controls reachable within one viewport on common laptop sizes.
- Avoid decorative changes that reduce move readability.
- Preserve animation smoothness and low re-render behavior.
- Keep primary actions visually dominant.

## Load References On Demand

- Layout constraints: `references/layout-rules.md`
- Color and typography rules: `references/visual-system.md`
