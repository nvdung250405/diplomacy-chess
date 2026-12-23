export type KeybindAction =
  | "ATTACK"
  | "DEFEND"
  | "RELIC_IRON_HORSE"
  | "RELIC_MAGIC_CROSSBOW"
  | "RELIC_CO_LOA_SEAL"
  | "LOCK_ORDERS"
  | "TOGGLE_HUD";

export type KeybindMap = Record<KeybindAction, string>;

export const KEYBINDS_STORAGE_KEY = "daiviet_custom_keybinds";
export const SHOW_KEYBIND_BADGES_STORAGE_KEY = "daiviet_show_keybind_badges";

export const KEYBIND_ACTION_LIST: readonly {
  readonly action: KeybindAction;
  readonly label: string;
}[] = [
  { action: "ATTACK", label: "Tiến công" },
  { action: "DEFEND", label: "Phòng thủ" },
  { action: "RELIC_IRON_HORSE", label: "Ngựa Sắt" },
  { action: "RELIC_MAGIC_CROSSBOW", label: "Nỏ Thần" },
  { action: "RELIC_CO_LOA_SEAL", label: "Ấn Cổ Loa" },
  { action: "LOCK_ORDERS", label: "Khóa / Mở khóa lệnh" },
  { action: "TOGGLE_HUD", label: "Ẩn / Hiện bảng Sứ quân" },
];

export const DEFAULT_KEYBINDS: Readonly<KeybindMap> = {
  ATTACK: "Digit1",
  DEFEND: "Digit2",
  RELIC_IRON_HORSE: "Digit3",
  RELIC_MAGIC_CROSSBOW: "Digit4",
  RELIC_CO_LOA_SEAL: "Digit5",
  LOCK_ORDERS: "Space",
  TOGGLE_HUD: "KeyO",
};

const FORBIDDEN_EXACT_CODES = new Set<string>([
  "Escape",
  "Enter",
  "NumpadEnter",
  "Tab",
  "Backspace",
  "Delete",
]);

const FORBIDDEN_PREFIXES = ["Shift", "Control", "Alt", "Meta"];

export function isForbiddenKeyCode(code: string): boolean {
  const trimmed = code.trim();
  if (!trimmed) return true;
  if (FORBIDDEN_EXACT_CODES.has(trimmed)) return true;
  return FORBIDDEN_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
}

/**
 * Rebinds `action` to `newCode`:
 * - Rejects forbidden/system keys (returns `current` unchanged).
 * - If `newCode` is already bound to another action, swaps both bindings.
 */
export function rebindAction(
  current: Readonly<KeybindMap>,
  action: KeybindAction,
  newCode: string,
): KeybindMap {
  if (isForbiddenKeyCode(newCode)) {
    return { ...current };
  }
  const previousCode = current[action];
  if (previousCode === newCode) {
    return { ...current };
  }

  const next: KeybindMap = { ...current };
  const conflictAction = (Object.keys(current) as KeybindAction[]).find(
    (key) => key !== action && current[key] === newCode,
  );
  if (conflictAction) {
    next[conflictAction] = previousCode;
  }
  next[action] = newCode;
  return next;
}

const SYMBOL_CODE_LABELS: Readonly<Record<string, string>> = {
  Space: "Space",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backquote: "`",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

export function formatKeyCodeLabel(code: string): string {
  if (SYMBOL_CODE_LABELS[code]) return SYMBOL_CODE_LABELS[code];
  if (code.startsWith("Digit") && code.length === 6) return code.slice(5);
  if (code.startsWith("Key") && code.length === 4) return code.slice(3);
  if (code.startsWith("Numpad") && code.length === 7) return `Num${code.slice(6)}`;
  return code;
}

export function loadKeybinds(): KeybindMap {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return { ...DEFAULT_KEYBINDS };
    }
    const raw = window.localStorage.getItem(KEYBINDS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_KEYBINDS };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_KEYBINDS };

    const result: KeybindMap = { ...DEFAULT_KEYBINDS };
    const used = new Set<string>();
    for (const item of KEYBIND_ACTION_LIST) {
      const value = parsed[item.action];
      if (typeof value === "string" && !isForbiddenKeyCode(value) && !used.has(value)) {
        result[item.action] = value;
        used.add(value);
      } else {
        return { ...DEFAULT_KEYBINDS };
      }
    }
    return result;
  } catch {
    return { ...DEFAULT_KEYBINDS };
  }
}

export function saveKeybinds(map: Readonly<KeybindMap>): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(KEYBINDS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or privacy-mode failures
  }
}

export function loadShowKeybindBadges(defaultValue = true): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return defaultValue;
    const raw = window.localStorage.getItem(SHOW_KEYBIND_BADGES_STORAGE_KEY);
    if (raw === null) return defaultValue;
    return raw !== "false";
  } catch {
    return defaultValue;
  }
}

export function saveShowKeybindBadges(show: boolean): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(SHOW_KEYBIND_BADGES_STORAGE_KEY, String(show));
  } catch {
    // Ignore storage quota or privacy-mode failures
  }
}
