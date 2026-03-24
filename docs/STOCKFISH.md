# Stockfish Troubleshooting

## Runtime errors

### `Stockfish factory not found`
- Cause: code expects factory API from a worker build that already runs as UCI worker.
- Fix in this app: use direct worker URL in `lib/stockfish/client.ts`.

### `WebAssembly.instantiate expected magic word ... found Not`
- Cause: wasm URL points to a missing asset and receives text/404.
- Check:
  - `public/stockfish/stockfish.wasm` exists
  - `.env` has valid `NEXT_PUBLIC_STOCKFISH_WASM_PATH`
  - Worker URL hash includes wasm path

## Asset copy
- Run `npm install` or `node scripts/copy-stockfish.mjs`
- Script copies a valid JS+WASM pair from `node_modules/stockfish/src`
