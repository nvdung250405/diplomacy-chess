import { describe, expect, it } from "vitest";
import { CORE_VERSION, GENERATOR_VERSION } from "@diplomacy-chess/game-core";
import { BOARD_RENDERER_MODULE } from "./modules/board-renderer/index.js";
import { TACTICAL_CONTROLS_MODULE } from "./modules/tactical-controls/index.js";
import { CHAT_OVERLAY_MODULE } from "./modules/chat-overlay/index.js";
import { LOBBY_NETWORK_MODULE } from "./modules/lobby-network/index.js";

describe("@diplomacy-chess/web smoke", () => {
  it("exposes all 4 frontend modules and links game-core", () => {
    expect(CORE_VERSION).toBe("0.1.0");
    expect(GENERATOR_VERSION).toBe("2.5.0");
    expect(BOARD_RENDERER_MODULE).toBe("board-renderer");
    expect(TACTICAL_CONTROLS_MODULE).toBe("tactical-controls");
    expect(CHAT_OVERLAY_MODULE).toBe("chat-overlay");
    expect(LOBBY_NETWORK_MODULE).toBe("lobby-network");
  });
});
