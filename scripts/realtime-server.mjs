import { WebSocketServer } from "ws";

const port = Number(process.env.REALTIME_PORT ?? 3010);
const wss = new WebSocketServer({ port });

const rooms = new Map();

function ensureRoom(gameId) {
  if (!rooms.has(gameId)) {
    rooms.set(gameId, {
      peers: new Set(),
      snapshot: null
    });
  }
  return rooms.get(gameId);
}

function broadcast(gameId, payload, except) {
  const room = rooms.get(gameId);
  if (!room) {
    return;
  }

  const json = JSON.stringify(payload);
  for (const peer of room.peers) {
    if (peer.readyState !== peer.OPEN || peer === except) {
      continue;
    }
    peer.send(json);
  }
}

wss.on("connection", (socket) => {
  let joinedGameId = null;

  socket.on("message", (raw) => {
    let payload;
    try {
      payload = JSON.parse(raw.toString());
    } catch {
      socket.send(JSON.stringify({ type: "error", message: "Invalid JSON payload." }));
      return;
    }

    if (payload.type === "join" && payload.gameId) {
      joinedGameId = String(payload.gameId);
      const room = ensureRoom(joinedGameId);
      room.peers.add(socket);

      socket.send(
        JSON.stringify({
          type: "reconnect_sync",
          gameId: joinedGameId,
          snapshot: room.snapshot
        })
      );
      return;
    }

    if (!joinedGameId) {
      socket.send(JSON.stringify({ type: "error", message: "Join a game room first." }));
      return;
    }

    const room = ensureRoom(joinedGameId);

    if (["game_state", "clock_tick", "move_committed", "analysis_progress"].includes(payload.type)) {
      room.snapshot = payload.snapshot ?? room.snapshot;
      broadcast(joinedGameId, payload, socket);
      return;
    }

    if (payload.type === "ping") {
      socket.send(
        JSON.stringify({
          type: "pong",
          ts: Date.now(),
          serverTs: Date.now(),
          clientTs: typeof payload.clientTs === "number" ? payload.clientTs : undefined
        })
      );
    }
  });

  socket.on("close", () => {
    if (!joinedGameId) {
      return;
    }

    const room = rooms.get(joinedGameId);
    if (!room) {
      return;
    }

    room.peers.delete(socket);
    if (room.peers.size === 0) {
      rooms.delete(joinedGameId);
    }
  });
});

wss.on("listening", () => {
  console.info(`[Realtime] WebSocket server listening on ws://localhost:${port}`);
});

wss.on("error", (error) => {
  if (error && error.code === "EADDRINUSE") {
    console.warn(`[Realtime] port ${port} already in use. Reusing existing realtime server.`);
    process.exit(0);
  }
  console.error("[Realtime] server error", error);
  process.exit(1);
});
