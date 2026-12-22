import type {
  MapSize,
  MapSizeSpec,
  MapSnapshotV25,
  PresetDefinition,
  PresetId,
} from "@diplomacy-chess/game-core";
import { create } from "zustand";
import { apiClient, ApiError } from "../api-client.js";
import { gameSocket } from "../socket-client.js";
import type {
  CreateRoomBody,
  RoomDetail,
  RoomSummary,
  UpdateRoomConfigBody,
} from "../types.js";

export function generateIdempotencyKey(): string {
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function toMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "Đã xảy ra lỗi khi tải dữ liệu sảnh chờ.";
}

export interface LobbyStoreState {
  presets: readonly PresetDefinition[];
  mapSizes: readonly MapSizeSpec[];
  rooms: readonly RoomSummary[];
  nextPageToken: string | null;
  filterMapSize: MapSize | null;
  currentRoom: RoomDetail | null;
  previewSnapshot: MapSnapshotV25 | null;
  previewKey: string | null;
  loading: boolean;
  previewLoading: boolean;
  previewError: string | null;
  error: string | null;
  startedMatchId: string | null;

  loadPresets(): Promise<void>;
  loadRooms(opts?: { reset?: boolean; mapSize?: MapSize | null }): Promise<void>;
  createRoom(body: CreateRoomBody): Promise<RoomDetail | null>;
  openRoom(roomCode: string): Promise<RoomDetail | null>;
  joinRoom(roomCode: string): Promise<RoomDetail | null>;
  updateRoomConfig(body: UpdateRoomConfigBody): Promise<boolean>;
  leaveRoom(): Promise<void>;
  clearCurrentRoom(): void;
  startMatch(): Promise<string | null>;
  loadPreview(mapSize: MapSize, seed: number): Promise<void>;
  createQuickPresetRoom(preset: PresetId): Promise<RoomDetail | null>;
  clearStartedMatchId(): void;
  clearError(): void;
  bindSocketEvents(): () => void;
}

export const useLobbyStore = create<LobbyStoreState>((set, get) => ({
  presets: [],
  mapSizes: [],
  rooms: [],
  nextPageToken: null,
  filterMapSize: null,
  currentRoom: null,
  previewSnapshot: null,
  previewKey: null,
  loading: false,
  previewLoading: false,
  previewError: null,
  error: null,
  startedMatchId: null,

  clearError() {
    set({ error: null });
  },

  clearStartedMatchId() {
    set({ startedMatchId: null });
  },

  async loadPresets() {
    try {
      const data = await apiClient.getMapPresets();
      set({ presets: data.presets, mapSizes: data.mapSizes });
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  async loadRooms(opts) {
    const reset = opts?.reset ?? true;
    const nextFilter = opts && "mapSize" in opts ? (opts.mapSize ?? null) : get().filterMapSize;
    const pageToken = reset ? undefined : (get().nextPageToken ?? undefined);

    set({ loading: true, error: null, filterMapSize: nextFilter });
    try {
      const data = await apiClient.listRooms({
        status: "OPEN",
        mapSize: nextFilter ?? undefined,
        pageToken,
        maxPageSize: 10,
      });
      set({
        rooms: reset ? data.items : [...get().rooms, ...data.items],
        nextPageToken: data.nextPageToken,
        loading: false,
      });
    } catch (err) {
      set({ loading: false, error: toMessage(err) });
    }
  },

  async createRoom(body) {
    set({ loading: true, error: null });
    try {
      const room = await apiClient.createRoom(body, generateIdempotencyKey());
      const switchingRoom = get().currentRoom?.roomCode !== room.roomCode;
      set({
        currentRoom: room,
        loading: false,
        ...(switchingRoom ? { previewSnapshot: null, previewKey: null, previewError: null } : {}),
      });
      gameSocket.joinRoom(room.roomCode);
      void get().loadPreview(room.config.mapSize, room.mapSeed);
      return room;
    } catch (err) {
      set({ loading: false, error: toMessage(err) });
      return null;
    }
  },

  async createQuickPresetRoom(preset) {
    return get().createRoom({ preset, isPublic: true });
  },

  async openRoom(roomCode) {
    set({ loading: true, error: null });
    try {
      const room = await apiClient.getRoom(roomCode.trim().toUpperCase());
      const switchingRoom = get().currentRoom?.roomCode !== room.roomCode;
      set({
        currentRoom: room,
        loading: false,
        ...(switchingRoom ? { previewSnapshot: null, previewKey: null, previewError: null } : {}),
      });
      gameSocket.joinRoom(room.roomCode);
      void get().loadPreview(room.config.mapSize, room.mapSeed);
      return room;
    } catch (err) {
      set({ loading: false, error: toMessage(err) });
      return null;
    }
  },

  async joinRoom(roomCode) {
    set({ loading: true, error: null });
    try {
      const room = await apiClient.joinRoom(roomCode.trim().toUpperCase());
      const switchingRoom = get().currentRoom?.roomCode !== room.roomCode;
      set({
        currentRoom: room,
        loading: false,
        ...(switchingRoom ? { previewSnapshot: null, previewKey: null, previewError: null } : {}),
      });
      gameSocket.joinRoom(room.roomCode);
      void get().loadPreview(room.config.mapSize, room.mapSeed);
      return room;
    } catch (err) {
      set({ loading: false, error: toMessage(err) });
      return null;
    }
  },

  async updateRoomConfig(body) {
    const room = get().currentRoom;
    if (!room) return false;
    set({ error: null });
    try {
      const updated = await apiClient.updateRoomConfig(room.roomCode, body);
      set({ currentRoom: updated });
      void get().loadPreview(updated.config.mapSize, updated.mapSeed);
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async leaveRoom() {
    const room = get().currentRoom;
    if (!room) return;
    try {
      await apiClient.leaveRoom(room.roomCode);
    } catch {
      // Ignore if room already closed
    }
    gameSocket.leaveRoom(room.roomCode);
    set({ currentRoom: null, previewSnapshot: null, previewKey: null, previewError: null });
    void get().loadRooms({ reset: true });
  },

  clearCurrentRoom() {
    const room = get().currentRoom;
    if (room) {
      gameSocket.leaveRoom(room.roomCode);
    }
    set({
      currentRoom: null,
      previewSnapshot: null,
      previewKey: null,
      previewError: null,
      error: null,
    });
  },

  async startMatch() {
    const room = get().currentRoom;
    if (!room) return null;
    set({ loading: true, error: null });
    try {
      const started = await apiClient.startMatch(room.roomCode, generateIdempotencyKey());
      set({ loading: false, startedMatchId: started.matchId });
      return started.matchId;
    } catch (err) {
      set({ loading: false, error: toMessage(err) });
      return null;
    }
  },

  async loadPreview(mapSize, seed) {
    const key = `${mapSize}:${seed}`;
    if (get().previewKey === key && get().previewSnapshot) return;
    set({
      previewLoading: true,
      previewKey: key,
      previewError: null,
    });
    try {
      const snapshot = await apiClient.previewMap(mapSize, seed);
      if (get().previewKey === key) {
        set({ previewSnapshot: snapshot, previewLoading: false, previewError: null });
      }
    } catch (err) {
      if (get().previewKey === key) {
        const message = toMessage(err);
        set({ previewLoading: false, previewError: message, error: message });
      }
    }
  },

  bindSocketEvents() {
    const offState = gameSocket.on("room:state", (payload) => {
      const current = get().currentRoom;
      if (!current || current.roomCode !== payload.roomCode) return;
      set({
        currentRoom: {
          ...current,
          status: payload.status,
          hostUserId: payload.hostUserId,
          config: payload.config,
          members: payload.members,
          warningLowPlayers: payload.warningLowPlayers,
        },
      });
    });

    const offCfg = gameSocket.on("room:config:updated", (payload) => {
      const current = get().currentRoom;
      if (!current || current.roomCode !== payload.roomCode) return;
      set({
        currentRoom: {
          ...current,
          config: payload.config,
          mapSeed: payload.mapPreviewMeta.mapSeed,
          warningLowPlayers: payload.warningLowPlayers,
        },
      });
      void get().loadPreview(payload.config.mapSize, payload.mapPreviewMeta.mapSeed);
    });

    const offStarted = gameSocket.on("room:started", (payload) => {
      const current = get().currentRoom;
      if (!current || current.roomCode !== payload.roomCode) return;
      set({
        currentRoom: { ...current, status: "IN_GAME", matchId: payload.matchId },
        startedMatchId: payload.matchId,
      });
    });

    return () => {
      offState();
      offCfg();
      offStarted();
    };
  },
}));
