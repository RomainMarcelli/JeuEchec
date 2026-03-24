# Echec Pro

Application d'echecs moderne type chess.com / lichess avec:

- UI premium sans scroll global (layout 3 colonnes)
- Sidebar gauche repliable: `Jouer`, `Analyse`, `Parties`, `Statistiques`, `Parametres`
- Zone centrale: echiquier responsive, barre d'avantage, captures, controls
- Sidebar droite: timeline d'analyse, historique, stats, table des coups
- Mode plein ecran (focus mode) pour jouer en immersion
- Time controls complets: illimite (par defaut), bullet/blitz/rapid/classical + increment, plus mode personnalise (ex: 7+3)
- Clocks live serveur autoritaire (`/api/v1/games/:id/clock`) + perte au temps geree
- Premove (clic + drag), raccourci `U` pour undo en mode coach
- Jeu complet (roque, en passant, promotion, mat/pat, historique)
- IA Stockfish configurable par ELO (600 par defaut)
- Analyse post-partie 2 phases (rapide puis approfondie)
- Classification detaillee (brillant/meilleur/excellent/bon/imprecision/erreur/gaffe/rate)
- Graphe d'evaluation et suggestions de variantes
- Themes tactiques automatiques (fourchette, clouage, enfilade, piece pendue, roi expose, surcharge)
- Rapport coach "30 secondes"
- API v1 (`/api/v1`) pour live/reconnect/analyse/training/puzzles
- Service WebSocket dedie (realtime events)
- Indicateur qualite reseau en UI (etat, latence, jitter)
- Hardening securite: rate limiting auth + headers HTTP de securite
- ELO joueur persistant (+3 victoire, -3 defaite, +1 nul)
- Authentification complete (compte + session cookie): username, email, mot de passe
- Historique des parties persistant + reset API/UI

## Stack

- Frontend: Next.js 15, React 19, TypeScript, Tailwind CSS
- Backend: API Routes Next.js (Node runtime) avec provider DB unifie SQLite/PostgreSQL
- Moteur: Stockfish via Web Worker UCI
- Base de donnees: SQLite (`better-sqlite3`) + migration one-shot PostgreSQL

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
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/echec_pro
ECHEC_DB_PROVIDER=sqlite
REALTIME_PORT=3010
NEXT_PUBLIC_REALTIME_URL=ws://localhost:3010
AUTH_LOGIN_RATE_LIMIT_MAX=20
AUTH_LOGIN_RATE_LIMIT_WINDOW_MS=300000
AUTH_REGISTER_RATE_LIMIT_MAX=10
AUTH_REGISTER_RATE_LIMIT_WINDOW_MS=600000
GAME_CREATE_RATE_LIMIT_MAX=40
GAME_CREATE_RATE_LIMIT_WINDOW_MS=60000
GAME_MOVE_RATE_LIMIT_MAX=400
GAME_MOVE_RATE_LIMIT_WINDOW_MS=60000
```

Pour basculer runtime PostgreSQL:

```env
ECHEC_DB_PROVIDER=postgres
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/echec_pro
```

## Scripts utiles

```bash
npm run dev
npm run dev:full
npm run test
npm run e2e:install
npm run e2e
npm run build
npm run start
npm run realtime:dev
npm run db:migrate:postgres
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
