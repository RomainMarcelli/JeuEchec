# Echec Pro

Application d'echecs moderne type chess.com / lichess avec:

- UI premium responsive avec mode clair/sombre
- Mode plein ecran pour jouer en immersion
- Jeu complet (roque, en passant, promotion, mat/pat, historique)
- IA Stockfish configurable par ELO
- Analyse post-partie detaillee (best/excellent/bon/imprecision/erreur/gaffe/brillant)
- Graphe d'evaluation et suggestions de variantes
- ELO joueur persistant (+3 victoire, -3 defaite, +1 nul)
- Historique des parties persistant

## Stack

- Frontend: Next.js 15, React 19, TypeScript, Tailwind CSS
- Backend: API Routes Next.js (Node runtime)
- Moteur: Stockfish via Web Worker UCI
- Base de donnees: SQLite (`better-sqlite3`)

## Installation

```bash
npm install
npm run dev
```

Application: `http://localhost:3000`

## Variables d'environnement

Un fichier `.env` est fourni:

```env
NEXT_PUBLIC_STOCKFISH_WORKER_PATH=/stockfish/stockfish.js
NEXT_PUBLIC_STOCKFISH_WASM_PATH=/stockfish/stockfish.wasm
NEXT_PUBLIC_DEFAULT_BOT_ELO=600
NEXT_PUBLIC_ENGINE_DEBUG=1
```

## Scripts utiles

```bash
npm run dev
npm run build
npm run start
```

## Documentation

- Index: `docs/INDEX.md`
- Architecture: `docs/ARCHITECTURE.md`
- API: `docs/API.md`
- UI/UX: `docs/UI-UX.md`
- Stockfish troubleshooting: `docs/STOCKFISH.md`
- Skills: `docs/SKILLS.md`

## Skills crees pour l'app

- `skills/echec-stockfish-recovery`
- `skills/echec-ui-polish`
- `skills/echec-analysis-ops`

## Note sur Stockfish

En cas d'update de dependances, le script `postinstall` recopie automatiquement un couple JS/WASM valide vers `public/stockfish/`.
