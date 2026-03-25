export type RealtimeEvent =
  | { type: "game_state"; gameId: string; snapshot: unknown }
  | { type: "clock_tick"; gameId: string; snapshot: unknown }
  | { type: "move_committed"; gameId: string; snapshot: unknown }
  | { type: "analysis_progress"; gameId: string; snapshot: unknown }
  | { type: "reconnect_sync"; gameId: string; snapshot: unknown }
  | { type: "connection_state"; state: "connecting" | "connected" | "disconnected" | "error" }
  | { type: "error"; message: string }
  | { type: "pong"; ts: number; clientTs?: number; serverTs?: number };

type RealtimeOutboundEvent =
  | { type: "game_state"; gameId: string; snapshot: unknown }
  | { type: "clock_tick"; gameId: string; snapshot: unknown }
  | { type: "move_committed"; gameId: string; snapshot: unknown }
  | { type: "analysis_progress"; gameId: string; snapshot: unknown }
  | { type: "ping"; clientTs: number };

export class RealtimeClient {
  private socket: WebSocket | null = null;
  private listeners = new Set<(event: RealtimeEvent) => void>();
  private connectedGameId: string | null = null;

  private emit(event: RealtimeEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  connect(gameId: string): void {
    if (typeof window === "undefined") {
      return;
    }

    if (this.connectedGameId === gameId && this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.disconnect();
    this.emit({ type: "connection_state", state: "connecting" });

    const url = process.env.NEXT_PUBLIC_REALTIME_URL?.trim();
    if (!url) {
      this.emit({ type: "connection_state", state: "disconnected" });
      return;
    }

    this.connectedGameId = gameId;
    this.socket = new WebSocket(url);

    this.socket.onopen = () => {
      this.emit({ type: "connection_state", state: "connected" });
      this.socket?.send(
        JSON.stringify({
          type: "join",
          gameId
        })
      );
    };

    this.socket.onmessage = (event) => {
      try {
        const payload = JSON.parse(String(event.data)) as RealtimeEvent;
        this.emit(payload);
      } catch {
        // ignore malformed messages
      }
    };

    this.socket.onerror = () => {
      this.emit({ type: "connection_state", state: "error" });
    };

    this.socket.onclose = () => {
      this.emit({ type: "connection_state", state: "disconnected" });
    };
  }

  send(event: RealtimeOutboundEvent): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return;
    }
    this.socket.send(JSON.stringify(event));
  }

  subscribe(listener: (event: RealtimeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
    this.connectedGameId = null;
    this.emit({ type: "connection_state", state: "disconnected" });
  }
}

export const realtimeClient = new RealtimeClient();
