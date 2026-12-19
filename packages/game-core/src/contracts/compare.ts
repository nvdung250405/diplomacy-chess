/**
 * Deterministic locale-independent ASCII / UTF-16 code-unit string comparator.
 * Ensures identical sorting and tie-breaking across Windows, Linux (musl), and browsers.
 */
export function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
