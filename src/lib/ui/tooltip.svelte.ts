/**
 * One shared tooltip for the whole shell. Elements opt in with the
 * `use:tooltip` action; `TooltipHost.svelte` renders the bubble.
 */
import type { ActionReturn } from "svelte/action";

export interface TooltipContent {
  label: string;
  /** Already formatted shortcut, shown dimmed after the label. */
  shortcut?: string | null;
  placement?: "bottom" | "top" | "right";
}

export type TooltipParam = string | TooltipContent | null | undefined;

interface TooltipState {
  content: TooltipContent;
  rect: DOMRect;
}

const SHOW_DELAY_MS = 450;
/** When a tooltip was visible very recently, the next one shows immediately. */
const WARM_WINDOW_MS = 400;

class TooltipStore {
  current = $state<TooltipState | null>(null);
  #timer: ReturnType<typeof setTimeout> | null = null;
  #owner: HTMLElement | null = null;
  #lastHidden = 0;

  show(owner: HTMLElement, content: TooltipContent, immediate = false): void {
    this.#clearTimer();
    this.#owner = owner;
    const warm = performance.now() - this.#lastHidden < WARM_WINDOW_MS;
    const display = () => {
      if (this.#owner !== owner || !owner.isConnected) return;
      this.current = { content, rect: owner.getBoundingClientRect() };
    };
    if (immediate || warm || this.current) display();
    else this.#timer = setTimeout(display, SHOW_DELAY_MS);
  }

  hide(owner?: HTMLElement): void {
    if (owner && owner !== this.#owner) return;
    this.#clearTimer();
    if (this.current) this.#lastHidden = performance.now();
    this.#owner = null;
    this.current = null;
  }

  #clearTimer(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }
}

export const tooltipStore = new TooltipStore();

function normalize(param: TooltipParam): TooltipContent | null {
  if (!param) return null;
  return typeof param === "string" ? { label: param } : param.label ? param : null;
}

/** `use:tooltip={"Label"}` or `use:tooltip={{ label, shortcut }}`. */
export function tooltip(node: HTMLElement, param: TooltipParam): ActionReturn<TooltipParam> {
  let content = normalize(param);
  const enter = () => content && tooltipStore.show(node, content);
  const leave = () => tooltipStore.hide(node);
  const focus = () => {
    if (content && node.matches(":focus-visible")) tooltipStore.show(node, content, true);
  };
  node.addEventListener("pointerenter", enter);
  node.addEventListener("pointerleave", leave);
  node.addEventListener("pointerdown", leave);
  node.addEventListener("focus", focus);
  node.addEventListener("blur", leave);
  return {
    update(next) {
      content = normalize(next);
      if (!content) tooltipStore.hide(node);
    },
    destroy() {
      node.removeEventListener("pointerenter", enter);
      node.removeEventListener("pointerleave", leave);
      node.removeEventListener("pointerdown", leave);
      node.removeEventListener("focus", focus);
      node.removeEventListener("blur", leave);
      tooltipStore.hide(node);
    },
  };
}
