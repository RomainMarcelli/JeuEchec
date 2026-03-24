# Architecture

## Frontend
- Next.js App Router
- React client app in `components/chess/ChessApp.tsx`
- Reusable UI widgets: promotion dialog, evaluation chart

## Engine Layer
- Stockfish runs in a dedicated web worker loaded from `/public/stockfish/stockfish.js`
- Worker communication is UCI text protocol
- Requests are serialized in `lib/stockfish/client.ts`

## Backend/API
- `GET/POST /api/profile`: player ELO profile
- `GET/POST /api/games`: game history and persistence

## Persistence
- SQLite file in `data/echec.db`
- Schema initialized lazily in `lib/db.ts`

## Analysis Pipeline
- Analyze each move with Stockfish in `lib/chess/analysis.ts`
- Classify move quality in `lib/chess/classification.ts`
