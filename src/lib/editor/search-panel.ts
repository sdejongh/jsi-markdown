/**
 * Search/replace panel for `@codemirror/search` (`createPanel`), styled with the
 * design tokens: one compact row with option toggles and a match counter, and
 * a collapsible replace row. Texts come from `EditorState.phrases`.
 */
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  SearchQuery,
  selectMatches,
  setSearchQuery,
} from "@codemirror/search";
import { runScopeHandlers, type EditorView, type Panel, type ViewUpdate } from "@codemirror/view";

const ICONS = {
  chevron: '<path d="m9 18 6-6-6-6"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  all: '<path d="M3 5h.01M3 12h.01M3 19h.01M8 5h13M8 12h13M8 19h13"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
};

function icon(name: keyof typeof ICONS): string {
  return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

const panels = new WeakMap<EditorView, JsiSearchPanel>();
const MAX_COUNT = 9999;

/** The mounted search panel of a view, if open. */
export function searchPanelOf(view: EditorView): JsiSearchPanel | undefined {
  return panels.get(view);
}

export function createSearchPanel(view: EditorView): Panel {
  return new JsiSearchPanel(view);
}

export class JsiSearchPanel implements Panel {
  dom: HTMLElement;
  top = true;
  private query: SearchQuery;
  private searchField: HTMLInputElement;
  private replaceField: HTMLInputElement;
  private toggles: Record<"caseSensitive" | "wholeWord" | "regexp", HTMLButtonElement>;
  private replaceRow: HTMLElement;
  private expand: HTMLButtonElement;
  private count: HTMLElement;
  private countTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private view: EditorView) {
    const phrase = (text: string) => view.state.phrase(text);
    this.query = getSearchQuery(view.state);

    const button = (name: string, label: string, content: string, onclick: () => void, extra = "") => {
      const el = document.createElement("button");
      el.type = "button";
      el.name = name;
      el.className = `jsi-search-button ${extra}`;
      el.title = label;
      el.setAttribute("aria-label", label);
      el.innerHTML = content;
      el.addEventListener("click", onclick);
      return el;
    };
    const field = (name: string, label: string, value: string) => {
      const el = document.createElement("input");
      el.className = "cm-textfield jsi-search-field";
      el.name = name;
      el.value = value;
      el.placeholder = label;
      el.setAttribute("aria-label", label);
      el.spellcheck = false;
      el.addEventListener("input", () => this.commit());
      return el;
    };
    const toggle = (key: "caseSensitive" | "wholeWord" | "regexp", label: string, text: string) => {
      const el = button(key, label, text, () => {
        el.setAttribute("aria-pressed", String(el.getAttribute("aria-pressed") !== "true"));
        this.commit();
      }, "jsi-search-toggle");
      el.setAttribute("aria-pressed", String(this.query[key]));
      return el;
    };

    this.searchField = field("search", phrase("Find"), this.query.search);
    this.searchField.setAttribute("main-field", "true");
    this.replaceField = field("replace", phrase("Replace"), this.query.replace);
    this.toggles = {
      caseSensitive: toggle("caseSensitive", phrase("match case"), "Aa"),
      wholeWord: toggle("wholeWord", phrase("by word"), "<u>ab</u>"),
      regexp: toggle("regexp", phrase("regexp"), ".*"),
    };

    this.expand = button("expand", phrase("Toggle replace"), icon("chevron"), () => this.showReplace(!this.#replaceVisible, !this.#replaceVisible), "jsi-search-expand");
    this.count = document.createElement("span");
    this.count.className = "jsi-search-count";
    this.count.setAttribute("aria-live", "polite");

    const findBox = document.createElement("div");
    findBox.className = "jsi-search-box";
    findBox.append(this.searchField, this.toggles.caseSensitive, this.toggles.wholeWord, this.toggles.regexp);

    const row1 = document.createElement("div");
    row1.className = "jsi-search-row";
    row1.append(
      this.expand,
      findBox,
      this.count,
      button("prev", phrase("previous"), icon("up"), () => findPrevious(view)),
      button("next", phrase("next"), icon("down"), () => findNext(view)),
      button("select", phrase("all"), icon("all"), () => selectMatches(view)),
      button("close", phrase("close"), icon("close"), () => closeSearchPanel(view), "jsi-search-close"),
    );

    this.replaceRow = document.createElement("div");
    this.replaceRow.className = "jsi-search-row jsi-search-replace";
    const replaceBox = document.createElement("div");
    replaceBox.className = "jsi-search-box";
    replaceBox.append(this.replaceField);
    const textButton = (name: string, label: string, run: () => void) =>
      button(name, label, label, run, "jsi-search-text-button");
    this.replaceRow.append(
      replaceBox,
      textButton("replace", phrase("replace"), () => replaceNext(view)),
      textButton("replaceAll", phrase("replace all"), () => replaceAll(view)),
    );

    this.dom = document.createElement("div");
    this.dom.className = "cm-search jsi-search";
    this.dom.append(row1, this.replaceRow);
    this.dom.addEventListener("keydown", (event) => this.keydown(event));
    this.showReplace(this.query.replace !== "");
    this.scheduleCount();
  }

  #replaceVisible = false;

  get replaceVisible(): boolean {
    return this.#replaceVisible;
  }

  showReplace(visible: boolean, focus = false): void {
    if (this.view.state.readOnly) visible = false;
    this.#replaceVisible = visible;
    this.replaceRow.hidden = !visible;
    this.expand.setAttribute("aria-expanded", String(visible));
    this.dom.classList.toggle("jsi-search-with-replace", visible);
    if (visible && focus) {
      this.replaceField.focus();
      this.replaceField.select();
    }
  }

  focusSearch(): void {
    this.searchField.focus();
    this.searchField.select();
  }

  mount(): void {
    panels.set(this.view, this);
    this.focusSearch();
  }

  destroy(): void {
    if (panels.get(this.view) === this) panels.delete(this.view);
    if (this.countTimer) clearTimeout(this.countTimer);
  }

  update(update: ViewUpdate): void {
    for (const tr of update.transactions) {
      for (const effect of tr.effects) {
        if (effect.is(setSearchQuery) && !effect.value.eq(this.query)) this.setQuery(effect.value);
      }
    }
    if (update.docChanged || update.selectionSet) this.scheduleCount();
  }

  private commit(): void {
    const query = new SearchQuery({
      search: this.searchField.value,
      replace: this.replaceField.value,
      caseSensitive: this.toggles.caseSensitive.getAttribute("aria-pressed") === "true",
      wholeWord: this.toggles.wholeWord.getAttribute("aria-pressed") === "true",
      regexp: this.toggles.regexp.getAttribute("aria-pressed") === "true",
    });
    if (query.eq(this.query)) return;
    this.query = query;
    this.view.dispatch({ effects: setSearchQuery.of(query) });
    this.scheduleCount();
  }

  private setQuery(query: SearchQuery): void {
    this.query = query;
    this.searchField.value = query.search;
    this.replaceField.value = query.replace;
    for (const key of ["caseSensitive", "wholeWord", "regexp"] as const) {
      this.toggles[key].setAttribute("aria-pressed", String(query[key]));
    }
    this.scheduleCount();
  }

  private keydown(event: KeyboardEvent): void {
    if (runScopeHandlers(this.view, event, "search-panel")) {
      event.preventDefault();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeSearchPanel(this.view);
      this.view.focus();
    } else if (event.key === "Enter" && event.target === this.searchField) {
      event.preventDefault();
      if (event.altKey) selectMatches(this.view);
      else (event.shiftKey ? findPrevious : findNext)(this.view);
    } else if (event.key === "Enter" && event.target === this.replaceField) {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey || event.altKey) replaceAll(this.view);
      else replaceNext(this.view);
    }
  }

  private scheduleCount(): void {
    if (this.countTimer) clearTimeout(this.countTimer);
    this.countTimer = setTimeout(() => {
      this.countTimer = null;
      this.updateCount();
    }, 80);
  }

  private updateCount(): void {
    const query = this.query;
    const state = this.view.state;
    const phrase = (text: string, ...insert: unknown[]) => state.phrase(text, ...insert);
    this.dom.classList.remove("jsi-search-nomatch");
    if (!query.search) {
      this.count.textContent = "";
      return;
    }
    if (!query.valid) {
      this.count.textContent = phrase("invalid regexp");
      this.dom.classList.add("jsi-search-nomatch");
      return;
    }
    const selection = state.selection.main;
    const cursor = query.getCursor(state) as Iterator<{ from: number; to: number }>;
    let total = 0;
    let current = 0;
    for (let next = cursor.next(); !next.done; next = cursor.next()) {
      total++;
      if (next.value.from === selection.from && next.value.to === selection.to) current = total;
      if (total > MAX_COUNT) break;
    }
    if (!total) {
      this.count.textContent = phrase("no results");
      this.dom.classList.add("jsi-search-nomatch");
    } else if (total > MAX_COUNT) {
      this.count.textContent = phrase("$+ matches", MAX_COUNT);
    } else if (current) {
      this.count.textContent = phrase("$1 of $2", current, total);
    } else {
      this.count.textContent = phrase(total === 1 ? "1 match" : "$ matches", total);
    }
  }
}
