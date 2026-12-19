import { afterEach, describe, expect, it } from "vitest";
import {
  TFT_CHAT_DEFAULT_POS,
  TFT_CHAT_POS_STORAGE_KEY,
  clampOverlayPosition,
  insertProvinceMention,
  loadTftChatPosition,
  openChatHeadIds,
} from "./helpers.js";

describe("chat-overlay pure helpers", () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it("enforces at most 2 open Chat Head windows simultaneously (FIFO eviction)", () => {
    expect(openChatHeadIds([], "ch-1")).toEqual(["ch-1"]);
    expect(openChatHeadIds(["ch-1"], "ch-2")).toEqual(["ch-1", "ch-2"]);
    // Clicking already-open channel does not duplicate
    expect(openChatHeadIds(["ch-1", "ch-2"], "ch-1")).toEqual(["ch-1", "ch-2"]);
    // Opening a 3rd channel evicts oldest (ch-1)
    expect(openChatHeadIds(["ch-1", "ch-2"], "ch-3")).toEqual(["ch-2", "ch-3"]);
  });

  it("inserts [Tên Tỉnh] cleanly and deduplicates mentioned provinceIds", () => {
    const first = insertProvinceMention({ text: "", mentionedIds: [] }, "p1", "Cổ Loa");
    expect(first).toEqual({
      text: "[Cổ Loa] ",
      mentionedIds: ["p1"],
    });

    const second = insertProvinceMention(
      { text: "Đánh vào", mentionedIds: [] },
      "p2",
      "Hoa Lư",
    );
    expect(second).toEqual({
      text: "Đánh vào [Hoa Lư] ",
      mentionedIds: ["p2"],
    });

    const duplicate = insertProvinceMention(second, "p2", "Hoa Lư");
    expect(duplicate.text).toBe("Đánh vào [Hoa Lư] [Hoa Lư] ");
    expect(duplicate.mentionedIds).toEqual(["p2"]);
  });

  it("clamps TFT overlay coordinates safely inside viewport and falls back in Node env", () => {
    expect(clampOverlayPosition({ x: -50, y: -10 }, 1280, 720, 300, 250)).toEqual({
      x: 8,
      y: 8,
    });
    expect(clampOverlayPosition({ x: 10, y: 20 }, 1280, 720, 300, 250, 8, 60)).toEqual({
      x: 10,
      y: 60,
    });
    expect(clampOverlayPosition({ x: 2000, y: 1000 }, 1280, 720, 300, 250)).toEqual({
      x: 972,
      y: 462,
    });
    expect(loadTftChatPosition()).toEqual(TFT_CHAT_DEFAULT_POS);
    expect(loadTftChatPosition({ x: 20, y: 24 })).toEqual({ x: 20, y: 24 });
  });

  it("clamps persisted TFT chat position with y < 60 up to y = 64 to avoid header overlap", () => {
    const store = new Map<string, string>();
    store.set(TFT_CHAT_POS_STORAGE_KEY, JSON.stringify({ x: 24, y: 16 }));
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, val: string) => store.set(key, val),
      },
    };
    expect(loadTftChatPosition()).toEqual({ x: 24, y: 64 });

    store.set(TFT_CHAT_POS_STORAGE_KEY, JSON.stringify({ x: 40, y: 120 }));
    expect(loadTftChatPosition()).toEqual({ x: 40, y: 120 });
  });
});
