# Stockfish Runtime Checklist

1. Confirm `public/stockfish/stockfish.js` exists.
2. Confirm `public/stockfish/stockfish.wasm` exists.
3. Confirm `.env` points to `/stockfish/stockfish.js` and `/stockfish/stockfish.wasm`.
4. Confirm worker URL hash injects wasm path (`worker.js#<wasm-path>`).
5. Confirm browser network tab returns `200` and `application/wasm` for wasm.
6. Confirm `bestmove` lines are received for every `go` command.
