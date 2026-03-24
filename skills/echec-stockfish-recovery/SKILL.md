---
name: echec-stockfish-recovery
description: Diagnose and fix Stockfish integration issues for the Echec Pro app. Use when the chess engine fails to load, wasm compilation crashes, worker messages are malformed, analysis hangs, or bestmove responses are missing.
---

# Echec Stockfish Recovery

Use this skill to stabilize Stockfish worker execution in this codebase.

## Execute Recovery Workflow

1. Verify public assets exist: `public/stockfish/stockfish.js` and `public/stockfish/stockfish.wasm`.
2. Verify `.env` paths: `NEXT_PUBLIC_STOCKFISH_WORKER_PATH` and `NEXT_PUBLIC_STOCKFISH_WASM_PATH`.
3. Verify worker URL hash wiring in `lib/stockfish/client.ts`.
4. Verify `scripts/copy-stockfish.mjs` still targets a valid pair from `node_modules/stockfish/src`.
5. Rebuild (`npm run build`) and check browser console for wasm/factory/runtime errors.

## Patch Rules

- Keep Stockfish worker communication UCI-based.
- Keep analysis requests serialized through queueing.
- Never hardcode environment-specific hostnames.
- Keep explicit timeout handling for long calculations.

## Load References On Demand

- Engine runtime checklist: `references/stockfish-runtime-checklist.md`
- Error map and fixes: `references/error-signatures.md`
