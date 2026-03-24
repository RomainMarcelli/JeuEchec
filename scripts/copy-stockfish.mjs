import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

// Keep a stable filename in /public so worker URL and .env stay simple.
const root = process.cwd();
const candidatePairs = [
  {
    js: "node_modules/stockfish/src/stockfish-17.1-lite-single-03e3232.js",
    wasm: "node_modules/stockfish/src/stockfish-17.1-lite-single-03e3232.wasm"
  },
  {
    js: "node_modules/stockfish/src/stockfish-nnue-16-single.js",
    wasm: "node_modules/stockfish/src/stockfish-nnue-16-single.wasm"
  }
];

const selected = candidatePairs
  .map((entry) => ({
    js: resolve(root, entry.js),
    wasm: resolve(root, entry.wasm)
  }))
  .find((entry) => existsSync(entry.js) && existsSync(entry.wasm));

if (!selected) {
  console.warn("[stockfish] No compatible JS/WASM pair found. Worker will fail until stockfish assets are available.");
  process.exit(0);
}

const jsDestination = resolve(root, "public/stockfish/stockfish.js");
const wasmDestination = resolve(root, "public/stockfish/stockfish.wasm");
mkdirSync(dirname(jsDestination), { recursive: true });
copyFileSync(selected.js, jsDestination);
copyFileSync(selected.wasm, wasmDestination);

console.log(`[stockfish] copied ${selected.js} -> ${jsDestination}`);
console.log(`[stockfish] copied ${selected.wasm} -> ${wasmDestination}`);
