import { resolveMatchConfig } from "@diplomacy-chess/game-core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { RoomDetail, UserProfile } from "../types.js";

const mockAuthState: { user: UserProfile | null } = {
  user: {
    id: "host-1",
    email: null,
    username: "Host",
    isGuest: true,
    createdAt: "2026-12-18T12:00:00.000Z",
  },
};

const mockLobbyState: {
  currentRoom: RoomDetail | null;
  previewSnapshot: null;
  previewLoading: boolean;
  previewError: string | null;
  loading: boolean;
  updateRoomConfig: () => Promise<boolean>;
  loadPreview: () => Promise<void>;
  leaveRoom: () => Promise<void>;
  startMatch: () => Promise<string | null>;
} = {
  currentRoom: null,
  previewSnapshot: null,
  previewLoading: false,
  previewError: null,
  loading: false,
  updateRoomConfig: async () => true,
  loadPreview: async () => undefined,
  leaveRoom: async () => undefined,
  startMatch: async () => null,
};

vi.mock("../stores/auth-store.js", () => ({
  useAuthStore: () => mockAuthState,
}));

vi.mock("../stores/lobby-store.js", () => ({
  useLobbyStore: () => mockLobbyState,
}));

import { RoomDetailView } from "./RoomDetailView.js";

describe("RoomDetailView config form", () => {
  const baseRoom = {
    roomCode: "ELITE1",
    status: "OPEN" as const,
    hostUserId: "host-1",
    isPublic: true,
    mapSeed: 101,
    members: [],
    warningLowPlayers: false,
    matchId: null,
    createdAt: "2026-12-18T12:00:00.000Z",
  };

  it("shows armyMode dropdown, hides Phase 2 dropdown, and hides eliteUnitCap in CLASSIC_CITY_LINKED", () => {
    mockLobbyState.currentRoom = {
      ...baseRoom,
      config: { ...resolveMatchConfig("BLITZ"), armyMode: "CLASSIC_CITY_LINKED" },
    };

    const html = renderToStaticMarkup(createElement(RoomDetailView, { onLeftRoom: () => undefined }));
    expect(html).toContain("Chế độ quân số");
    expect(html).toContain("Theo số Thành (Chuẩn)");
    expect(html).toContain("Tinh binh (Giới hạn quân)");
    expect(html).not.toContain("Giới hạn quân</span>");
    expect(html).not.toContain("Pha 2 (Sinh/Giải tán)");
  });

  it("shows eliteUnitCap dropdown (3/4/5) and revive hint in ELITE_CAP mode", () => {
    mockLobbyState.currentRoom = {
      ...baseRoom,
      config: { ...resolveMatchConfig("BLITZ"), armyMode: "ELITE_CAP", eliteUnitCap: 4 },
    };

    const html = renderToStaticMarkup(createElement(RoomDetailView, { onLeftRoom: () => undefined }));
    expect(html).toContain("Giới hạn quân");
    expect(html).toContain("3 quân");
    expect(html).toContain("4 quân");
    expect(html).toContain("5 quân");
    expect(html).toContain(
      "Hồi sinh tối đa 1 quân/vòng tại Thành trống (đứng giữ thành 1 vòng). Thành vẫn là mốc thắng.",
    );
    expect(html).not.toContain("Pha 2 (Sinh/Giải tán)");
  });

  it("renders preset buttons inside a role=group (not label) and marks the matching preset pressed", () => {
    mockLobbyState.currentRoom = {
      ...baseRoom,
      config: resolveMatchConfig("BLITZ"),
    };

    const html = renderToStaticMarkup(createElement(RoomDetailView, { onLeftRoom: () => undefined }));
    expect(html).toContain('role="group" aria-label="Áp nhanh Preset"');
    expect(html).toContain('data-preset="BLITZ" aria-pressed="true"');
    expect(html).toContain('data-preset="STANDARD" aria-pressed="false"');
  });
});
