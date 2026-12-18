import type { PlayerScopedMatchState } from "@diplomacy-chess/game-core";
import { io, type Socket } from "socket.io-client";
import type {
  MatchFinishedSocketPayload,
  OrderLockProgressSocketPayload,
  PhaseChangedSocketPayload,
  PhaseResolvedSocketPayload,
  RoomConfigUpdatedSocketPayload,
  RoomStartedSocketPayload,
  RoomStateSocketPayload,
  SaveDraftOrdersSocketPayload,
  SocketErrorPayload,
} from "./types.js";

const DEFAULT_SOCKET_URL = "http://localhost:3000";

function readSocketUrl(): string {
  const raw =
    typeof import.meta !== "undefined" && import.meta.env
      ? (import.meta.env.VITE_SOCKET_URL as string | undefined)
      : undefined;
  return (raw?.trim() || DEFAULT_SOCKET_URL).replace(/\/+$/, "");
}

export interface ServerToClientEvents {
  "room:state": (payload: RoomStateSocketPayload) => void;
  "room:config:updated": (payload: RoomConfigUpdatedSocketPayload) => void;
  "room:started": (payload: RoomStartedSocketPayload) => void;
  "match:state": (payload: PlayerScopedMatchState) => void;
  "order:lock:progress": (payload: OrderLockProgressSocketPayload) => void;
  "phase:changed": (payload: PhaseChangedSocketPayload) => void;
  "phase:resolved": (payload: PhaseResolvedSocketPayload) => void;
  "match:finished": (payload: MatchFinishedSocketPayload) => void;
  "socket:error": (payload: SocketErrorPayload) => void;
}

export class GameSocketClient {
  private readonly url: string;
  private socket: Socket | null = null;
  private activeToken: string | null = null;
  private activeRoomCode: string | null = null;
  private activeMatchId: string | null = null;
  private readonly listeners = new Map<
    keyof ServerToClientEvents,
    Set<(...args: never[]) => void>
  >();

  constructor(url: string = readSocketUrl()) {
    this.url = url;
  }

  public connect(token: string): void {
    if (this.socket && this.activeToken === token && this.socket.connected) {
      return;
    }

    if (this.socket && this.activeToken !== token) {
      this.socket.disconnect();
      this.socket = null;
    }

    this.activeToken = token;
    if (!this.socket) {
      const sock = io(this.url, {
        transports: ["websocket"],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 800,
        auth: { token },
      });

      sock.on("connect", () => {
        if (this.activeMatchId) {
          sock.emit("match:sync", { matchId: this.activeMatchId });
        } else if (this.activeRoomCode) {
          sock.emit("room:join", { roomCode: this.activeRoomCode });
        }
      });

      const events: (keyof ServerToClientEvents)[] = [
        "room:state",
        "room:config:updated",
        "room:started",
        "match:state",
        "order:lock:progress",
        "phase:changed",
        "phase:resolved",
        "match:finished",
        "socket:error",
      ];
      for (const event of events) {
        sock.on(event, (payload: unknown) => {
          const handlers = this.listeners.get(event);
          if (!handlers) return;
          for (const handler of handlers) {
            (handler as (arg: unknown) => void)(payload);
          }
        });
      }

      this.socket = sock;
    } else if (!this.socket.connected) {
      this.socket.auth = { token };
      this.socket.connect();
    }
  }

  public disconnect(): void {
    this.activeRoomCode = null;
    this.activeMatchId = null;
    this.activeToken = null;
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
  }

  public on<K extends keyof ServerToClientEvents>(
    event: K,
    handler: ServerToClientEvents[K],
  ): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    const fn = handler as unknown as (...args: never[]) => void;
    set.add(fn);
    return () => {
      set?.delete(fn);
    };
  }

  // --- Lobby emitters ---
  public joinRoom(roomCode: string): void {
    this.activeRoomCode = roomCode;
    this.activeMatchId = null;
    if (this.socket?.connected) {
      this.socket.emit("room:join", { roomCode });
    }
  }

  public leaveRoom(roomCode: string): void {
    if (this.activeRoomCode === roomCode) {
      this.activeRoomCode = null;
    }
    if (this.socket?.connected) {
      this.socket.emit("room:leave", { roomCode });
    }
  }

  // --- Gameplay emitters ---
  public syncMatch(matchId: string): void {
    this.activeMatchId = matchId;
    this.activeRoomCode = null;
    if (this.socket?.connected) {
      this.socket.emit("match:sync", { matchId });
    }
  }

  public clearActiveMatch(): void {
    this.activeMatchId = null;
  }

  public saveDraftOrders(payload: SaveDraftOrdersSocketPayload): void {
    this.socket?.emit("order:draft:save", payload);
  }

  public lockOrders(matchId: string, round: number): void {
    this.socket?.emit("order:lock", { matchId, round });
  }

  public unlockOrders(matchId: string, round: number): void {
    this.socket?.emit("order:unlock", { matchId, round });
  }

  public forceAdvancePhase(matchId: string, round: number): void {
    this.socket?.emit("phase:force_advance", { matchId, round });
  }

  public submitBuild(matchId: string, round: number, provinceIds: readonly string[]): void {
    this.socket?.emit("build:submit", { matchId, round, provinceIds });
  }

  public voteDraw(matchId: string, round: number, accept: boolean): void {
    this.socket?.emit("draw:vote", { matchId, round, accept });
  }

  public surrender(matchId: string): void {
    this.socket?.emit("match:surrender", { matchId });
  }
}

export const gameSocket = new GameSocketClient();
