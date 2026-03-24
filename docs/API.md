# API Contract

## Authentication

All game/profile endpoints are user-scoped and require a valid session cookie.
Sensitive endpoints are rate-limited and can return `429` with `Retry-After`.

### `POST /api/auth/register`
Body: `{ username, email, password }`
Creates account, profile row and session cookie.

### `POST /api/auth/login`
Body: `{ email, password }`
Returns `{ user }` and sets session cookie.

### `POST /api/auth/logout`
Clears session and cookie.

### `GET /api/auth/me`
Returns `{ user }` for active session.

## `GET /api/profile`
Returns `{ id, initialElo, currentElo }` for current user.

## `POST /api/profile`
Body: `{ initialElo?: number, currentElo?: number }`
Updates profile values for current user.

## `GET /api/games`
Returns recent games for current user with parsed `moves` and `analysis` arrays.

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

## `DELETE /api/games`
Deletes all stored games for current user and returns `{ ok: true, deleted: number }`.
Used by the history reset flow in the UI.

## API v1 (premium flow)

### `POST /api/v1/games`
Body:
- `playerColor`: `white | black` (optional)
- `timeControl`: `{ preset, initialMs, incrementMs }` (optional)

If omitted, default is `unlimited` with no countdown.
`preset` accepts `unlimited | bullet | blitz | rapid | classical | custom`.

Creates a live game session and returns:
- `game`: `{ id, reconnectToken, fen, clocks, moves, status, timeControl }`

### `POST /api/v1/games/:gameId/move`
Body:
- `moveUci`: string

Commits a move on server state and returns:
- `legal`: boolean
- `appliedMoveUci`: string | null
- `game`: updated live game state

Server clock is authoritative: elapsed time is computed from `lastMoveAt`, not from client input.

### `GET /api/v1/games/:gameId/clock`
Returns authoritative live snapshot for the current game (`game`) and keeps timeout state in sync.

### `POST /api/v1/games/:gameId/reconnect`
Body:
- `reconnectToken`: string (optional)

Returns current live game snapshot for reconnect.

### `POST /api/v1/analysis/:gameId/start`
Body:
- `phase`: `quick | deep`
- `payload`: analysis rows
- `summary`: aggregate counters
- `liveGameId`: string (optional)

Stores a staged analysis snapshot.

### `GET /api/v1/analysis/:gameId`
Returns stored reports:
- `reports[]`
- `latest`

### `GET /api/v1/training/plan`
Returns personalized training plan:
- weekly trend
- recurring errors
- plan items (opening/tactic/endgame/time).

### `GET /api/v1/puzzles/next`
Returns next due puzzle from user errors or auto-generates from history.

### `POST /api/v1/puzzles/:puzzleId/attempt`
Body:
- `success`: boolean
- `playedMoveUci`: string

Updates spaced repetition schedule and stores attempt.
