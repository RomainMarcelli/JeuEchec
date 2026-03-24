# Projet Echec Pro

Derniere mise a jour: 2026-03-24

## Vision

Echec Pro est une application d'echecs fullstack orientee entrainement et analyse, avec une UX premium, une IA Stockfish configurable, un systeme ELO persistant et une experience de review pedagogique.

## Stack technique

- Frontend: Next.js (App Router), React 19, TypeScript, Tailwind + CSS custom
- Backend: API routes Next.js (runtime Node.js) + API v1 versionnee
- Moteur IA: Stockfish (double worker: live eval + analyse)
- Realtime: service WebSocket dedie (`scripts/realtime-server.mjs`)
- Base de donnees: provider unifie SQLite/PostgreSQL + script de migration PostgreSQL
- Securite: rate limiting sur endpoints sensibles + headers HTTP renforces

## Architecture

### Frontend

- `components/chess/ChessApp.tsx`
  - orchestrateur principal (etat de partie, bot, UI, review, auth)
- `components/chess/LeftSidebar.tsx`
  - navigation gauche repliable (`Jouer`, `Analyse`, `Parties`, `Statistiques`, `Parametres`)
- `components/chess/AdvantageBar.tsx`
  - barre d'avantage verticale basee sur eval Stockfish
- `components/chess/CapturedPieces.tsx`
  - pieces capturees en icones + score materiel
- `components/chess/ReviewTimeline.tsx`
  - timeline d'analyse (qualite, meilleur coup, explication)
- `components/chess/EvaluationChart.tsx`
  - graphique d'evaluation
- `components/chess/PostGameInsightsModal.tsx`
  - modal post-partie (resume + analyse complete)
- `components/chess/GameEndEffects.tsx`
  - animation victoire/defaite/nulle

### Backend

- `app/api/auth/register/route.ts`
  - inscription (username, email, mot de passe) + session + rate-limit
- `app/api/auth/login/route.ts`
  - connexion + session + rate-limit
- `app/api/auth/logout/route.ts`
  - deconnexion + suppression cookie
- `app/api/auth/me/route.ts`
  - utilisateur connecte courant
- `app/api/profile/route.ts`
  - GET: charge/cree profil (auth requis)
  - POST: met a jour ELO initial/courant
- `app/api/games/route.ts`
  - GET: liste parties recentes (auth requis)
  - POST: sauvegarde partie + maj ELO
  - DELETE: reset historique
- `app/api/v1/games/*`
  - creation live game, commit move, reconnect, tick clock autoritaire
- `app/api/v1/analysis/*`
  - stockage des phases d'analyse rapide/profonde
- `app/api/v1/training/plan/route.ts`
  - plan d'entrainement personnalise
- `app/api/v1/puzzles/*`
  - generation des puzzles depuis erreurs + attempts

### Domaine / metier

- `lib/elo.ts`
  - regles ELO (+3 win, -3 loss, +1 draw)
- `lib/chess/classification.ts`
  - classification coup (`best`, `excellent`, `good`, `inaccuracy`, `mistake`, `blunder`, `brilliant`, `miss`)
- `lib/chess/analysis.ts`
  - pipeline d'analyse post-partie en 2 phases + explications coach + themes tactiques
- `lib/chess/training.ts`
  - generation plan d'entrainement + puzzles + repetition espacee
- `lib/openings.ts`
  - detection d'ouvertures SAN
- `lib/stockfish/client.ts`
  - clients UCI dedies (live/analyse), cache FEN, prewarm WASM
- `lib/realtime/client.ts`
  - client WebSocket des evenements `game_state`, `move_committed`, `analysis_progress`, et heartbeat reseau
- `lib/live-clock.ts`
  - calcul de clock autoritaire cote serveur (elapsed depuis `lastMoveAt`, timeout, increment)
- `lib/network-quality.ts`
  - calcul latence/jitter + grade reseau pour l'UI
- `lib/db.ts`
  - schema SQLite etendu (`live_games`, `analysis_reports`, `training_plans`, `puzzles`, `puzzle_attempts`)
- `lib/auth.ts`
  - hash mot de passe (scrypt), verification, gestion sessions/cookies
- `lib/security/rate-limit.ts`
  - extraction IP, limite par fenetre glissante, Retry-After

## Parcours utilisateur

1. L'utilisateur cree un compte ou se connecte.
2. L'app demarre en mode sombre avec son coupe, temps illimite et joueur blanc par defaut.
3. Il lance une partie contre le bot (ELO par defaut 600, auto-sync avec ELO joueur).
4. Le jeu applique toutes les regles officielles (roque, en passant, promotion, mat/pat).
5. Les coups legaux sont affiches (dot noir / capture avec anneau rouge).
6. Depuis "Paramettre de jeu":
   - choix couleur joueur (blanc/noir/aleatoire)
   - choix cadence (illimite, bullet, blitz, rapid, classical)
   - choix cadence personnalisee (ex: 7+3, 12+0)

7. Pendant la partie:
   - clocks bullet/blitz/rapid/classical + increment, tick serveur autoritaire
   - premove (clic/drag) et undo rapide en mode coach
   - barre d'avantage reactive
   - captures visibles en haut/bas du board
   - commit live des coups vers `/api/v1/games/:id/move` (sans temps client)
   - sync horloge periodique via `/api/v1/games/:id/clock`
   - reconnexion via `/api/v1/games/:id/reconnect` + websocket `reconnect_sync`
   - indicateur qualite reseau (etat + latence + jitter)
7. En fin de partie:
   - animation resultat
   - analyse post-partie
   - modal de resume puis vue detaillee
8. Historique:
   - la partie est stockee en DB
   - clic sur une partie => mode review sur le board

## UX et design

- layout 3 colonnes sans scroll global
- menu lateral gauche repliable via icone
- page `Parametres` dediee (ELO joueur, definir ELO, restart, analyse, son, theme)
- mode focus plein ecran avec echiquier + panneau analyse
- fullscreen + review toujours visible en analyse
- micro-interactions premium:
  - transitions de surfaces et boutons
  - hover dynamique sur timeline/historique
  - animations d'entree
  - accessibilite `prefers-reduced-motion`

## Performance

- Stockfish execute en Web Worker
- deux workers dedies (live eval + analyse)
- cache d'analyses par FEN
- prechargement/warmup moteur au bootstrap
- pipeline asynchrone rapide puis enrichi
- fallback rapide si timeout moteur
- rendu React optimise (memo, effets cibles)

## Variables d'environnement

- `NEXT_PUBLIC_STOCKFISH_WORKER_PATH`
- `NEXT_PUBLIC_STOCKFISH_WASM_PATH`
- `NEXT_PUBLIC_DEFAULT_BOT_ELO`
- `NEXT_PUBLIC_ENGINE_DEBUG`
- `ECHEC_DB_PATH` (tests ou override local)
- `DATABASE_URL` (migration PostgreSQL)
- `REALTIME_PORT`
- `NEXT_PUBLIC_REALTIME_URL`

## Dossier de tests

Le dossier `tests/` contient les tests unitaires.

- `tests/elo.test.ts`
- `tests/openings.test.ts`
- `tests/classification.test.ts`
- `tests/analysis.test.ts`
- `tests/api.profile.test.ts`
- `tests/api.games.test.ts`
- `tests/api.v1.training.test.ts`
- `tests/training.test.ts`
- `tests/api.v1.games.test.ts`
- `tests/live-clock.test.ts`
- `tests/network-quality.test.ts`
- `tests/api.auth.security.test.ts`

## E2E Playwright

- Config: `playwright.config.ts`
- Scenarios: `tests/e2e/auth-and-play.spec.ts`
- Commandes:
  - `npm run e2e:install`
  - `npm run e2e`

Execution:

```bash
npm run test
```

## Maintenance continue (obligatoire)

Ce fichier doit etre mis a jour a chaque evolution majeure.

Checklist minimale a chaque livraison:

1. Mettre a jour la section "Derniere mise a jour".
2. Documenter les nouvelles fonctionnalites UX/metier.
3. Mettre a jour l'architecture (composants/routes/libs).
4. Ajouter/mettre a jour les tests dans `tests/`.
5. Verifier que les scripts (`lint`, `test`, `build`) passent.

## Roadmap recommandee

1. Brancher API v1 live game dans le front (commit/reconnect temps reel complet).
2. Activer provider PostgreSQL runtime (au-dela du script de migration one-shot).
3. Ajouter anti-cheat standard (telemetrie timing + flags de revue).
4. Ajouter mode tournois + defis quotidiens + puzzle race.
