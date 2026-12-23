import { describe, expect, it } from "vitest";
import {
  DEFAULT_KEYBINDS,
  formatKeyCodeLabel,
  rebindAction,
} from "./keybinds.js";

describe("tactical-controls keybinds", () => {
  it("rebinds an action to a new valid key code", () => {
    const next = rebindAction(DEFAULT_KEYBINDS, "ATTACK", "KeyZ");
    expect(next.ATTACK).toBe("KeyZ");
    expect(next.DEFEND).toBe(DEFAULT_KEYBINDS.DEFEND);
  });

  it("swaps bindings automatically when target key code collides with another action", () => {
    const next = rebindAction(DEFAULT_KEYBINDS, "ATTACK", "Digit2");
    expect(next.ATTACK).toBe("Digit2");
    expect(next.DEFEND).toBe("Digit1");
  });

  it("rejects forbidden system keys like Escape, Tab, Enter, Backspace, Delete, and modifiers", () => {
    for (const badCode of [
      "Escape",
      "Tab",
      "Enter",
      "Backspace",
      "Delete",
      "ShiftLeft",
      "ControlRight",
      "AltLeft",
      "MetaLeft",
    ]) {
      expect(rebindAction(DEFAULT_KEYBINDS, "ATTACK", badCode)).toEqual(DEFAULT_KEYBINDS);
    }
  });

  it("formats physical key codes into compact labels", () => {
    expect(formatKeyCodeLabel("Digit1")).toBe("1");
    expect(formatKeyCodeLabel("KeyQ")).toBe("Q");
    expect(formatKeyCodeLabel("Space")).toBe("Space");
    expect(formatKeyCodeLabel("Numpad5")).toBe("Num5");
    expect(formatKeyCodeLabel("Slash")).toBe("/");
  });
});
