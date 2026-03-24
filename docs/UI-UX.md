# UI and Fullscreen

## Main UI
- 3-column app shell with no global scroll:
  - left sidebar: navigation (`Jouer`, `Analyse`, `Parties`, `Statistiques`)
  - center zone: board, advantage bar, captured pieces, controls
  - right sidebar: timeline/review, recent games, stats, move table
- Dark mode enabled by default.
- Move hints:
  - quiet move: black center dot
  - capture move: black dot + red ring
- Last move is highlighted.

## Fullscreen / Focus Mode
- `Plein ecran` button switches to focus mode.
- Focus mode hides sidebars and keeps only the central board column.
- Board size is computed from container dimensions via `ResizeObserver` to prevent clipping.

## Review UX
- Clicking a recent game opens review mode on the same board.
- Move navigation: previous/next controls.
- Right timeline exposes move quality, best move, evaluation, and suggested line.

## Control Surface
- Replay
- Restart
- Analyse
- Theme toggle
- Sound toggle
- Bot ELO slider
- Profile ELO setup
