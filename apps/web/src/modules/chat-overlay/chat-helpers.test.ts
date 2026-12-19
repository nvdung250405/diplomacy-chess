import { describe, expect, it } from "vitest";
import {
  clampOverlayPosition,
  insertProvinceMention,
  loadTftChatPosition,
  openChatHeadIds,
} from "./helpers.js";

describe("chat-overlay pure helpers", () => {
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
    expect(clampOverlayPosition({ x: 2000, y: 1000 }, 1280, 720, 300, 250)).toEqual({
      x: 972,
      y: 462,
    });
    expect(loadTftChatPosition({ x: 20, y: 24 })).toEqual({ x: 20, y: 24 });
  });
});
