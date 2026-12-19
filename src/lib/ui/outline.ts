import type { OutlineItem } from "../core/types";

/**
 * Index of the outline item whose section contains the 1-based cursor line
 * (the last heading at or above the cursor), or -1.
 */
export function currentSection(items: readonly OutlineItem[], cursorLine: number): number {
  const line0 = cursorLine - 1;
  let low = 0;
  let high = items.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (items[mid].line <= line0) {
      found = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return found;
}
