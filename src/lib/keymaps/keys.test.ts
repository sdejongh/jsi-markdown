import { describe, expect, it } from "vitest";
import {
  detectPlatform,
  formatSequence,
  identifyEvent,
  normalizeKey,
  toPhysical,
  toStored,
  type KeyEventLike,
  type Platform,
} from "./keys";

describe("normalizeKey", () => {
  it("lower-cases, orders modifiers and resolves aliases", () => {
    expect(normalizeKey("Ctrl+Shift+P")).toBe("ctrl+shift+p");
    expect(normalizeKey("shift+mod+p")).toBe("mod+shift+p");
    expect(normalizeKey("Cmd+Option+Up")).toBe("alt+meta+up");
    expect(normalizeKey("meta+shift+alt+ctrl+x")).toBe("ctrl+alt+shift+meta+x");
    expect(normalizeKey("  Mod+K   Mod+S ")).toBe("mod+k mod+s");
    expect(normalizeKey("ctrl+x ctrl+s")).toBe("ctrl+x ctrl+s");
    expect(normalizeKey("Esc")).toBe("escape");
    expect(normalizeKey("ArrowLeft")).toBe("left");
    expect(normalizeKey("F11")).toBe("f11");
    expect(normalizeKey("ctrl++")).toBe("ctrl+plus");
    expect(normalizeKey("alt+%")).toBe("alt+%");
    expect(normalizeKey("mod+ù")).toBe("mod+ù");
  });

  it("rejects invalid sequences", () => {
    expect(normalizeKey("")).toBeNull();
    expect(normalizeKey("ctrl+")).toBeNull();
    expect(normalizeKey("ctrl+a+b")).toBeNull();
    expect(normalizeKey("ctrl+banana")).toBeNull();
    expect(normalizeKey("f25")).toBeNull();
    expect(normalizeKey("mod+k ctrl+")).toBeNull();
  });

  it("is idempotent", () => {
    for (const key of ["mod+shift+p", "ctrl+x ctrl+s", "alt+up", "f1", "mod+\\", "mod+,", "ctrl+c ctrl+s shift+c"]) {
      expect(normalizeKey(key)).toBe(key);
    }
  });
});

describe("toPhysical / toStored", () => {
  it("expands mod per platform", () => {
    expect(toPhysical("mod+shift+p", "linux")).toBe("ctrl+shift+p");
    expect(toPhysical("mod+shift+p", "windows")).toBe("ctrl+shift+p");
    expect(toPhysical("mod+shift+p", "mac")).toBe("shift+meta+p");
    expect(toPhysical("mod+k mod+s", "mac")).toBe("meta+k meta+s");
    expect(toPhysical("mod+ctrl+x", "linux")).toBe("ctrl+x");
  });

  it("stores the primary modifier as mod", () => {
    expect(toStored("ctrl+shift+p", "linux")).toBe("mod+shift+p");
    expect(toStored("shift+meta+p", "mac")).toBe("mod+shift+p");
    expect(toStored("ctrl+g", "mac")).toBe("ctrl+g");
    expect(toStored("meta+e", "windows")).toBe("meta+e");
  });
});

describe("detectPlatform", () => {
  it("reads userAgentData, then platform, then the user agent", () => {
    expect(detectPlatform({ userAgentData: { platform: "macOS" } } as unknown as Navigator)).toBe("mac");
    expect(detectPlatform({ platform: "Win32" } as Navigator)).toBe("windows");
    expect(detectPlatform({ platform: "Linux x86_64" } as Navigator)).toBe("linux");
    expect(detectPlatform({ platform: "", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)" } as Navigator)).toBe("mac");
    expect(detectPlatform(undefined)).toBe("linux");
  });
});

/** Synthetic event: `mods` is a string such as "ctrl+shift". */
function ev(key: string, code: string, mods = "", extra: Partial<KeyEventLike> = {}): KeyEventLike {
  const has = (m: string) => mods.split("+").includes(m);
  return { key, code, ctrlKey: has("ctrl"), altKey: has("alt"), shiftKey: has("shift"), metaKey: has("meta"), ...extra };
}

function chord(event: KeyEventLike, platform: Platform = "linux"): string | null {
  const result = identifyEvent(event, platform);
  return result.kind === "chord" ? result.chord : result.kind;
}

describe("identifyEvent - QWERTY", () => {
  it("letters, digits and punctuation", () => {
    expect(chord(ev("s", "KeyS", "ctrl"))).toBe("ctrl+s");
    expect(chord(ev("P", "KeyP", "ctrl+shift"))).toBe("ctrl+shift+p");
    expect(chord(ev("1", "Digit1", "ctrl"))).toBe("ctrl+1");
    expect(chord(ev("!", "Digit1", "ctrl+shift"))).toBe("ctrl+shift+1");
    expect(chord(ev("/", "Slash", "ctrl"))).toBe("ctrl+/");
    expect(chord(ev("?", "Slash", "ctrl+shift"))).toBe("ctrl+shift+/");
    expect(chord(ev("{", "BracketLeft", "ctrl+shift"))).toBe("ctrl+shift+[");
    expect(chord(ev("+", "Equal", "ctrl+shift"))).toBe("ctrl+shift+=");
    expect(chord(ev("-", "Minus", "ctrl"))).toBe("ctrl+-");
    expect(chord(ev("%", "Digit5", "alt+shift"))).toBe("alt+shift+5");
  });

  it("named keys keep every modifier", () => {
    expect(chord(ev("ArrowUp", "ArrowUp", "alt"))).toBe("alt+up");
    expect(chord(ev("ArrowDown", "ArrowDown", "ctrl+alt+shift"))).toBe("ctrl+alt+shift+down");
    expect(chord(ev("Enter", "Enter", "ctrl+shift"))).toBe("ctrl+shift+enter");
    expect(chord(ev(" ", "Space", "ctrl+shift"))).toBe("ctrl+shift+space");
    expect(chord(ev("F3", "F3", "shift"))).toBe("shift+f3");
    expect(chord(ev("Escape", "Escape"))).toBe("escape");
    expect(chord(ev("Tab", "Tab", "ctrl+shift"))).toBe("ctrl+shift+tab");
  });

  it("ignores modifiers, composition and unidentifiable keys", () => {
    expect(chord(ev("Control", "ControlLeft", "ctrl"))).toBe("none");
    expect(chord(ev("Shift", "ShiftLeft", "shift"))).toBe("none");
    expect(chord(ev("Meta", "MetaLeft", "meta"))).toBe("none");
    expect(chord(ev("a", "KeyA", "", { isComposing: true }))).toBe("none");
    expect(chord(ev("Process", "KeyA", "", { keyCode: 229 }))).toBe("none");
    expect(chord(ev("Unidentified", "", "ctrl"))).toBe("none");
  });

  it("numpad keys", () => {
    expect(chord(ev("+", "NumpadAdd", "ctrl"))).toBe("ctrl+plus");
    expect(chord(ev("-", "NumpadSubtract", "ctrl"))).toBe("ctrl+-");
    expect(chord(ev("0", "Numpad0", "ctrl"))).toBe("ctrl+0");
    expect(chord(ev("End", "Numpad1", "shift"))).toBe("shift+end");
    expect(chord(ev("Enter", "NumpadEnter", "ctrl"))).toBe("ctrl+enter");
  });

  it("follows the logical layout for letters (Dvorak) and falls back to code for other scripts", () => {
    // Dvorak: the key at the QWERTY "B" position types "x".
    expect(chord(ev("x", "KeyB", "ctrl"))).toBe("ctrl+x");
    // Russian layout: Ctrl+"с" (KeyC) is Ctrl+C.
    expect(chord(ev("с", "KeyC", "ctrl"))).toBe("ctrl+c");
    // Dead key on a letter position.
    expect(chord(ev("Dead", "KeyE", "alt"), "mac")).toBe("alt+e");
    // Dead key on a punctuation position.
    expect(chord(ev("Dead", "BracketLeft", "ctrl"))).toBe("ctrl+[");
  });
});

describe("identifyEvent - AZERTY (French)", () => {
  it("letters follow the labels, not the positions", () => {
    // AZERTY "A" sits at the QWERTY "Q" position, "Z" at "W".
    expect(chord(ev("a", "KeyQ", "ctrl"))).toBe("ctrl+a");
    expect(chord(ev("z", "KeyW", "ctrl"))).toBe("ctrl+z");
    expect(chord(ev("w", "KeyZ", "ctrl"))).toBe("ctrl+w");
    expect(chord(ev("m", "Semicolon", "ctrl"))).toBe("ctrl+m");
    expect(chord(ev("Z", "KeyW", "ctrl+shift"))).toBe("ctrl+shift+z");
  });

  it("digits work with and without Shift", () => {
    expect(chord(ev("&", "Digit1", "ctrl"))).toBe("ctrl+1");
    expect(chord(ev("1", "Digit1", "ctrl+shift"))).toBe("ctrl+1");
    expect(chord(ev("é", "Digit2", "ctrl"))).toBe("ctrl+2");
    expect(chord(ev("à", "Digit0", "ctrl"))).toBe("ctrl+0");
    expect(chord(ev("0", "Digit0", "ctrl+shift"))).toBe("ctrl+0");
    // The 6 key types "-": it is the minus key (zoom out); Shift+6 still gives 6.
    expect(chord(ev("-", "Digit6", "ctrl"))).toBe("ctrl+-");
    expect(chord(ev("6", "Digit6", "ctrl+shift"))).toBe("ctrl+6");
    expect(chord(ev("'", "Digit4", "ctrl"))).toBe("ctrl+'");
    expect(chord(ev("4", "Digit4", "ctrl+shift"))).toBe("ctrl+4");
  });

  it("punctuation needing Shift maps to the US base character", () => {
    expect(chord(ev("/", "Period", "ctrl+shift"))).toBe("ctrl+/");
    expect(chord(ev(".", "Comma", "ctrl+shift"))).toBe("ctrl+.");
    expect(chord(ev(",", "KeyM", "ctrl"))).toBe("ctrl+,");
    expect(chord(ev(";", "Comma", "ctrl"))).toBe("ctrl+;");
    expect(chord(ev("=", "Equal", "ctrl"))).toBe("ctrl+=");
    expect(chord(ev("+", "Equal", "ctrl+shift"))).toBe("ctrl+shift+=");
  });

  it("layout specific characters are kept as such", () => {
    expect(chord(ev("ù", "Quote", "ctrl"))).toBe("ctrl+ù");
    expect(chord(ev("%", "Quote", "alt+shift"))).toBe("alt+%");
    expect(chord(ev("<", "IntlBackslash", "ctrl"))).toBe("ctrl+<");
    expect(chord(ev(">", "IntlBackslash", "ctrl+shift"))).toBe("ctrl+>");
    expect(chord(ev("?", "KeyM", "ctrl+shift"))).toBe("ctrl+?");
    expect(chord(ev("$", "BracketRight", "ctrl"))).toBe("ctrl+$");
    expect(chord(ev("Dead", "BracketLeft", "ctrl"))).toBe("ctrl+[");
  });

  it("AltGr typing is never a shortcut", () => {
    const altGraph = { getModifierState: (key: string) => key === "AltGraph" };
    // Linux: AltGr+E reports AltGraph.
    expect(chord(ev("€", "KeyE", "", altGraph))).toBe("altgr");
    // Windows: AltGr is reported as Ctrl+Alt.
    expect(chord(ev("€", "KeyE", "ctrl+alt"), "windows")).toBe("altgr");
    expect(chord(ev("[", "Digit5", "ctrl+alt"), "windows")).toBe("altgr");
    expect(chord(ev("@", "Digit0", "ctrl+alt", altGraph), "windows")).toBe("altgr");
    // A real Ctrl+Alt+letter shortcut is still recognised.
    expect(chord(ev("s", "KeyS", "ctrl+alt"), "windows")).toBe("ctrl+alt+s");
    expect(chord(ev("ArrowUp", "ArrowUp", "ctrl+alt"), "windows")).toBe("ctrl+alt+up");
  });
});

describe("identifyEvent - macOS", () => {
  it("Option-modified characters fall back to the physical key", () => {
    expect(chord(ev("å", "KeyA", "alt"), "mac")).toBe("alt+a");
    expect(chord(ev("≈", "KeyX", "alt"), "mac")).toBe("alt+x");
    expect(chord(ev("˚", "KeyK", "alt"), "mac")).toBe("alt+k");
    expect(chord(ev("“", "BracketLeft", "alt+meta"), "mac")).toBe("alt+meta+[");
    expect(chord(ev("¡", "Digit1", "alt"), "mac")).toBe("alt+1");
  });

  it("Cmd shortcuts", () => {
    expect(chord(ev("s", "KeyS", "meta"), "mac")).toBe("meta+s");
    expect(chord(ev("z", "KeyZ", "meta+shift"), "mac")).toBe("shift+meta+z");
  });
});

describe("formatSequence", () => {
  const labels: Record<string, string> = { ctrl: "Ctrl", shift: "Shift", alt: "Alt", enter: "Enter", up: "Up", "meta.windows": "Win" };
  const label = (name: string) => labels[name];

  it("Windows/Linux style", () => {
    expect(formatSequence("mod+shift+p", "linux", label)).toBe("Ctrl+Shift+P");
    expect(formatSequence("mod+k mod+s", "windows", label)).toBe("Ctrl+K Ctrl+S");
    expect(formatSequence("alt+up", "linux", label)).toBe("Alt+Up");
    expect(formatSequence("mod+enter", "linux", label)).toBe("Ctrl+Enter");
    expect(formatSequence("mod+plus", "linux", label)).toBe("Ctrl++");
    expect(formatSequence("f11", "linux", label)).toBe("F11");
    expect(formatSequence("meta+e", "windows", label)).toBe("Win+E");
    expect(formatSequence("mod+,", "linux", label)).toBe("Ctrl+,");
  });

  it("macOS style", () => {
    expect(formatSequence("mod+shift+p", "mac")).toBe("⇧⌘P");
    expect(formatSequence("mod+k mod+s", "mac")).toBe("⌘K ⌘S");
    expect(formatSequence("ctrl+alt+shift+mod+up", "mac")).toBe("⌃⌥⇧⌘↑");
    expect(formatSequence("ctrl+g", "mac")).toBe("⌃G");
  });

  it("returns invalid input unchanged", () => {
    expect(formatSequence("ctrl+", "linux")).toBe("ctrl+");
  });
});
