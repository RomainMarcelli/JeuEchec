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
- `api.profile.test.ts`: contrat API profil
- `api.games.test.ts`: contrat API parties + reset

## Isolation base de donnees

Les tests API utilisent une base SQLite temporaire (variable `ECHEC_DB_PATH`) pour ne jamais modifier les donnees de l'app.
