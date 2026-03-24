# API Contract

## `GET /api/profile`
Returns `{ id, initialElo, currentElo }`.

## `POST /api/profile`
Body: `{ initialElo?: number, currentElo?: number }`
Updates profile values.

## `GET /api/games`
Returns recent games with parsed `moves` and `analysis` arrays.

## `POST /api/games`
Body:
- `result`: `win | loss | draw`
- `botElo`: number
- `playerColor`: `white | black`
- `opening`: string | null
- `pgn`: string
- `moves`: string[]
- `analysis`: MoveAnalysis[]

Persists game and updates profile ELO.
