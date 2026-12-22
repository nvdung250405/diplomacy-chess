import type { OrderInput } from "@diplomacy-chess/game-core";
import { describe, expect, it } from "vitest";
import {
  formatCountdown,
  getMatchStatusLabel,
  getPlayerStatusLabel,
  getRelicAvailability,
  pickNextUnitByTab,
  resolveShortcutCode,
  sortTargetsClockwise,
} from "./helpers.js";

describe("tactical-controls helpers", () => {
  it("disables CO_LOA_SEAL on ATTACK and MAGIC_CROSSBOW on DEFEND (2x3 matrix)", () => {
    const bag = ["IRON_HORSE", "MAGIC_CROSSBOW", "CO_LOA_SEAL"] as const;

    const onAttack = getRelicAvailability(bag, [], "ATTACK", "FULL");
    expect(onAttack.find((o) => o.relic === "IRON_HORSE")?.disabled).toBe(false);
    expect(onAttack.find((o) => o.relic === "MAGIC_CROSSBOW")?.disabled).toBe(false);
    expect(onAttack.find((o) => o.relic === "CO_LOA_SEAL")?.disabled).toBe(true);

    const onDefend = getRelicAvailability(bag, [], "DEFEND", "FULL");
    expect(onDefend.find((o) => o.relic === "IRON_HORSE")?.disabled).toBe(false);
    expect(onDefend.find((o) => o.relic === "CO_LOA_SEAL")?.disabled).toBe(false);
    expect(onDefend.find((o) => o.relic === "MAGIC_CROSSBOW")?.disabled).toBe(true);
  });

  it("enforces remaining relic quota across draftOrders and disables all when relicMode=OFF", () => {
    const drafts: OrderInput[] = [
      {
        unitProvinceId: "p1",
        actionType: "ATTACK",
        targetProvinceId: "p3",
        relic: "IRON_HORSE",
        orderIndex: 0,
      },
    ];

    // Editing another unit: IRON_HORSE quota exhausted
    const forOther = getRelicAvailability(["IRON_HORSE"], drafts, "ATTACK", "FULL", "p2");
    expect(forOther.find((o) => o.relic === "IRON_HORSE")?.disabled).toBe(true);
    expect(forOther.find((o) => o.relic === "IRON_HORSE")?.remainingCount).toBe(0);

    // Editing p1 itself: keeps its own IRON_HORSE available
    const forSame = getRelicAvailability(["IRON_HORSE"], drafts, "ATTACK", "FULL", "p1");
    expect(forSame.find((o) => o.relic === "IRON_HORSE")?.disabled).toBe(false);

    // CLASSIC mode (relicMode=OFF): everything disabled
    const classic = getRelicAvailability(["IRON_HORSE", "CO_LOA_SEAL"], [], "DEFEND", "OFF");
    expect(classic.every((o) => o.disabled)).toBe(true);
  });

  it("formats countdown timer accurately with clockOffsetMs and returns Tự do for null", () => {
    expect(formatCountdown(null, 0, Date.now())).toBe("Tự do");

    const now = Date.parse("2026-12-18T12:00:00.000Z");
    const ends = "2026-12-18T12:01:35.000Z";
    expect(formatCountdown(ends, 0, now)).toBe("01:35");
    // Server is 5 seconds ahead of client -> 5 fewer seconds left
    expect(formatCountdown(ends, 5000, now)).toBe("01:30");
    // Past deadline clamps to 00:00
    expect(formatCountdown(ends, 120_000, now)).toBe("00:00");
  });

  it("maps PlayerStatus and MatchStatus enums to Vietnamese labels", () => {
    expect(getPlayerStatusLabel("ALIVE")).toBe("Đang chiến đấu");
    expect(getPlayerStatusLabel("ELIMINATED")).toBe("Bị loại");
    expect(getPlayerStatusLabel("SURRENDERED")).toBe("Đầu hàng");

    expect(getMatchStatusLabel("ACTIVE")).toBe("Đang diễn ra");
    expect(getMatchStatusLabel("FINISHED")).toBe("Đã kết thúc");
    expect(getMatchStatusLabel("ABORTED")).toBe("Đã hủy");
  });

  it("cycles units with Tab prioritizing unordered units before ordered ones", () => {
    const units = ["p1", "p2", "p3"];
    const ordered = new Set(["p1"]);

    // From nothing: picks first unordered unit (p2)
    expect(pickNextUnitByTab(units, ordered, null, 1)).toBe("p2");
    // Forward cycles unordered -> ordered -> wrap
    expect(pickNextUnitByTab(units, ordered, "p2", 1)).toBe("p3");
    expect(pickNextUnitByTab(units, ordered, "p3", 1)).toBe("p1");
    expect(pickNextUnitByTab(units, ordered, "p1", 1)).toBe("p2");
    // Backward from p2 goes to p1
    expect(pickNextUnitByTab(units, ordered, "p2", -1)).toBe("p1");
    // Empty unit list returns null
    expect(pickNextUnitByTab([], ordered, null, 1)).toBeNull();
  });

  it("sorts valid targets clockwise starting from 12 o'clock with origin first", () => {
    const coords = {
      center: { cx: 100, cy: 100 },
      north: { cx: 100, cy: 50 },
      ne: { cx: 140, cy: 60 },
      east: { cx: 150, cy: 100 },
      south: { cx: 100, cy: 150 },
      west: { cx: 50, cy: 100 },
      nw: { cx: 60, cy: 60 },
    };

    const unsorted = ["west", "south", "nw", "east", "center", "north", "ne"];
    expect(sortTargetsClockwise("center", unsorted, coords)).toEqual([
      "center",
      "north",
      "ne",
      "east",
      "south",
      "west",
      "nw",
    ]);

    // Without origin (attack targets)
    const noOrigin = ["south", "west", "east", "north"];
    expect(sortTargetsClockwise("center", noOrigin, coords)).toEqual([
      "north",
      "east",
      "south",
      "west",
    ]);

    // Missing origin coordinate falls back cleanly to original order
    expect(sortTargetsClockwise("missing", noOrigin, coords)).toEqual(noOrigin);
  });

  it("resolveShortcutCode prefers physical ev.code over Telex-transformed ev.key", () => {
    expect(resolveShortcutCode({ code: "KeyO", key: "ô" })).toBe("KeyO");
    expect(resolveShortcutCode({ code: "KeyW", key: "ư" })).toBe("KeyW");
    expect(resolveShortcutCode({ code: "", key: "o" })).toBe("o");
    expect(resolveShortcutCode({ code: "   ", key: "?" })).toBe("?");
  });
});
