# Echec Pro

Application d'echecs moderne type chess.com / lichess avec:

- UI premium sans scroll global (layout 3 colonnes)
- Sidebar gauche repliable: `Jouer`, `Analyse`, `Parties`, `Statistiques`, `Parametres`
- Zone centrale: echiquier responsive, barre d'avantage, captures, controls
- Sidebar droite: timeline d'analyse, historique, stats, table des coups
- Mode plein ecran (focus mode) pour jouer en immersion
- Jeu complet (roque, en passant, promotion, mat/pat, historique)
- IA Stockfish configurable par ELO (600 par defaut)
- Analyse post-partie detaillee (best/excellent/bon/imprecision/erreur/gaffe/brillant)
- Graphe d'evaluation et suggestions de variantes
- ELO joueur persistant (+3 victoire, -3 defaite, +1 nul)
- Authentification complete (compte + session cookie): username, email, mot de passe
- Historique des parties persistant + reset API/UI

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

Variables backend utiles:

```env
ECHEC_DB_PATH=data/echec.db
```

## Scripts utiles

```bash
npm run dev
npm run test
npm run build
npm run start
```

## Documentation

- Reference projet complete: `projet.md`
- Index: `docs/INDEX.md`
- Architecture: `docs/ARCHITECTURE.md`
- API: `docs/API.md`
- UI/UX: `docs/UI-UX.md`
- Stockfish troubleshooting: `docs/STOCKFISH.md`
- Skills: `docs/SKILLS.md`

## Tests unitaires

- Dossier des tests: `tests/`
- Lancement: `npm run test`

## Skills crees pour l'app

- `skills/echec-stockfish-recovery`
- `skills/echec-ui-polish`
- `skills/echec-analysis-ops`

## Note sur Stockfish

En cas d'update de dependances, le script `postinstall` recopie automatiquement un couple JS/WASM valide vers `public/stockfish/`.
