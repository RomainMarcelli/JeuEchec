# API Contract

## Authentication

All game/profile endpoints are user-scoped and require a valid session cookie.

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
