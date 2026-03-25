# Dossier de tests unitaires

Ce dossier contient les tests unitaires de l'application.

## Lancer les tests

```bash
npm run test
```

## Suites actuelles

- `elo.test.ts`: regles d'evolution ELO
- `openings.test.ts`: detection des ouvertures
- `classification.test.ts`: classification qualitative des coups
- `analysis.test.ts`: pipeline d'analyse et helpers textuels
- `chess-app.helpers.test.ts`: robustesse replay / SAN sur historique corrompu
- `review-timeline.test.ts`: logique de scope review (joueur vs adverse)
- `api.profile.test.ts`: contrat API profil
- `api.games.test.ts`: contrat API parties + reset
- `api.v1.games.contract.test.ts`: contrats API live `/api/v1/games/*`
- `non-regression.live-session.test.ts`: bugs connus live (invalid move, session inactive)

## Isolation base de donnees

Les tests API utilisent une base SQLite temporaire (variable `ECHEC_DB_PATH`) pour ne jamais modifier les donnees de l'app.

## E2E critiques

- `e2e/auth-and-play.spec.ts`: inscription + paramettres de jeu
- `e2e/critical-flows.spec.ts`: navigation critique + ouverture d'une review depuis historique
