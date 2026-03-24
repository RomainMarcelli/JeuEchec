# Error Signatures

## `Stockfish factory not found`
Cause: wrapping stockfish in a custom worker expecting a factory API.
Fix: use stockfish file directly as worker and communicate with UCI messages.

## `WebAssembly.instantiate expected magic word ... found 4e 6f 74 20`
Cause: wasm URL returns text (often `Not Found`) instead of binary wasm.
Fix: verify wasm path, public file existence, and worker hash wiring.

## Analysis timeout
Cause: engine hangs or request queue collisions.
Fix: keep single active request and enforce timeout/reject flow.
