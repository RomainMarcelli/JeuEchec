# Projet Echec Pro

Derniere mise a jour: 2026-03-24

## Vision

Echec Pro est une application d'echecs fullstack orientee entrainement et analyse, avec une UX premium, une IA Stockfish configurable, un systeme ELO persistant et une experience de review pedagogique.

## Stack technique

- Frontend: Next.js (App Router), React 19, TypeScript, Tailwind + CSS custom
- Backend: API routes Next.js (runtime Node.js)
- Moteur IA: Stockfish (Web Worker)
- Base de donnees: SQLite (`better-sqlite3`)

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
  - inscription (username, email, mot de passe) + session
- `app/api/auth/login/route.ts`
  - connexion + session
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

### Domaine / metier

- `lib/elo.ts`
  - regles ELO (+3 win, -3 loss, +1 draw)
- `lib/chess/classification.ts`
  - classification coup (`best`, `excellent`, `good`, `inaccuracy`, `mistake`, `blunder`, `brilliant`)
- `lib/chess/analysis.ts`
  - pipeline d'analyse post-partie via Stockfish
- `lib/openings.ts`
  - detection d'ouvertures SAN
- `lib/stockfish/client.ts`
  - client UCI avec queue + timeouts + fallback
- `lib/db.ts`
  - schema SQLite (`users`, `sessions`, `user_profiles`, `user_games`)
- `lib/auth.ts`
  - hash mot de passe (scrypt), verification, gestion sessions/cookies

## Parcours utilisateur

1. L'utilisateur cree un compte ou se connecte.
2. L'app demarre en mode sombre avec son coupe par defaut.
3. Il lance une partie contre le bot (ELO par defaut 600, slider ajustable).
4. Le jeu applique toutes les regles officielles (roque, en passant, promotion, mat/pat).
5. Les coups legaux sont affiches (dot noir / capture avec anneau rouge).
6. Pendant la partie:
   - barre d'avantage reactive
   - captures visibles en haut/bas du board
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
- micro-interactions premium:
  - transitions de surfaces et boutons
  - hover dynamique sur timeline/historique
  - animations d'entree
  - accessibilite `prefers-reduced-motion`

## Performance

- Stockfish execute en Web Worker
- queue de requetes moteur pour serialiser les analyses
- fallback rapide si timeout moteur
- rendu React optimise (memo, effets cibles)

## Variables d'environnement

- `NEXT_PUBLIC_STOCKFISH_WORKER_PATH`
- `NEXT_PUBLIC_STOCKFISH_WASM_PATH`
- `NEXT_PUBLIC_DEFAULT_BOT_ELO`
- `NEXT_PUBLIC_ENGINE_DEBUG`
- `ECHEC_DB_PATH` (tests ou override local)

## Dossier de tests

Le dossier `tests/` contient les tests unitaires.

- `tests/elo.test.ts`
- `tests/openings.test.ts`
- `tests/classification.test.ts`
- `tests/analysis.test.ts`
- `tests/api.profile.test.ts`
- `tests/api.games.test.ts`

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

1. Ajouter mode puzzle et entrainement thematique.
2. Ajouter heatmap erreurs par zones du board.
3. Ajouter explications IA plus contextuelles (plans strategiques).
4. Ajouter mode multi-parties de review avec filtres par type d'erreur.
