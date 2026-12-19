/**
 * Popup menus (dropdowns and context menus). One menu is open at a time;
 * `MenuHost.svelte` renders it.
 */
import type { IconComponent } from "./icons";

export interface MenuAction {
  kind?: "item";
  label: string;
  icon?: IconComponent;
  /** Already formatted shortcut label. */
  shortcut?: string | null;
  disabled?: boolean;
  danger?: boolean;
  /** Shows a check mark (radio/checkbox style items). */
  checked?: boolean;
  run: () => unknown;
}

export interface MenuSeparator {
  kind: "separator";
}

export interface MenuHeading {
  kind: "heading";
  label: string;
}

export type MenuEntry = MenuAction | MenuSeparator | MenuHeading;

export interface MenuRequest {
  items: MenuEntry[];
  /** Viewport coordinates (context menus) ... */
  x?: number;
  y?: number;
  /** ... or an anchor element (dropdowns): the menu opens below it. */
  anchor?: HTMLElement;
  align?: "start" | "end";
  /** Accessible label of the menu. */
  label?: string;
  /** Element focused again when the menu closes (default: the anchor or the previously focused element). */
  returnFocus?: HTMLElement | null;
}

class MenuStore {
  current = $state<MenuRequest | null>(null);

  open(request: MenuRequest): void {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.current = { ...request, returnFocus: request.returnFocus ?? request.anchor ?? previous };
  }

  /** Open as a context menu at the pointer position of `event`. */
  openAt(event: MouseEvent, items: MenuEntry[], label?: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.open({ items, x: event.clientX, y: event.clientY, label });
  }

  close(restoreFocus = true): void {
    const request = this.current;
    this.current = null;
    if (restoreFocus && request?.returnFocus?.isConnected) request.returnFocus.focus();
  }
}

export const menuStore = new MenuStore();
