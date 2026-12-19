/**
 * Key sequence model: platform detection, parsing/normalisation of key
 * sequence strings, keyboard event identification and display labels.
 *
 * Pure module (no Svelte state, no DOM access besides `navigator` for the
 * platform), unit tested in `keys.test.ts`.
 *
 * Two forms of a chord exist:
 * - the STORED form, used in presets, settings and the public API. It may use
 *   `mod` (Cmd on macOS, Ctrl elsewhere). Modifier order: mod, ctrl, alt, shift, meta.
 * - the PHYSICAL form, used for matching: `mod` expanded for the current
 *   platform. Modifier order: ctrl, alt, shift, meta.
 */

export type Platform = "mac" | "windows" | "linux";

let platformOverride: Platform | null = null;
let detectedPlatform: Platform | null = null;

/** Detect the OS from the webview (User-Agent Client Hints first, then the legacy fields). */
export function detectPlatform(nav: Partial<Navigator> | undefined = globalThis.navigator): Platform {
  const hints = (nav as { userAgentData?: { platform?: string } } | undefined)?.userAgentData?.platform;
  const source = `${hints ?? ""} ${nav?.platform ?? ""} ${nav?.userAgent ?? ""}`.toLowerCase();
  if (/mac|iphone|ipad|ipod|darwin/.test(source)) return "mac";
  if (/win/.test(source)) return "windows";
  return "linux";
}

/** The platform used for `mod`, platform variants of presets and labels. */
export function currentPlatform(): Platform {
  if (platformOverride) return platformOverride;
  detectedPlatform ??= detectPlatform();
  return detectedPlatform;
}

/** Force a platform (tests, previews). `null` restores detection. */
export function setPlatformOverride(platform: Platform | null): void {
  platformOverride = platform;
}

// --- Key names --------------------------------------------------------------------

/** Named (non character) keys of the sequence format. */
export const NAMED_KEYS = new Set([
  "enter",
  "escape",
  "tab",
  "space",
  "backspace",
  "delete",
  "insert",
  "up",
  "down",
  "left",
  "right",
  "home",
  "end",
  "pageup",
  "pagedown",
  "plus",
]);

/** Punctuation keys of the US layout, as typed without Shift. */
export const BASE_PUNCTUATION = new Set([",", ".", "/", "\\", "[", "]", "-", "=", "`", ";", "'"]);

const MODIFIER_NAMES = ["mod", "ctrl", "alt", "shift", "meta"] as const;
type ModifierName = (typeof MODIFIER_NAMES)[number];

const MODIFIER_ALIASES: Record<string, ModifierName> = {
  mod: "mod",
  ctrl: "ctrl",
  control: "ctrl",
  alt: "alt",
  option: "alt",
  opt: "alt",
  shift: "shift",
  meta: "meta",
  cmd: "meta",
  command: "meta",
  super: "meta",
  win: "meta",
};

const KEY_ALIASES: Record<string, string> = {
  esc: "escape",
  return: "enter",
  arrowup: "up",
  arrowdown: "down",
  arrowleft: "left",
  arrowright: "right",
  del: "delete",
  ins: "insert",
  pgup: "pageup",
  pgdn: "pagedown",
  pagedn: "pagedown",
  spacebar: "space",
  " ": "space",
};

function normaliseKeyName(raw: string): string | null {
  const lower = raw.toLowerCase();
  const name = KEY_ALIASES[lower] ?? lower;
  if (NAMED_KEYS.has(name)) return name;
  if (/^f([1-9]|1\d|2[0-4])$/.test(name)) return name;
  // Any single printable character (layout specific symbols such as "ù" or "<" included).
  if ([...name].length === 1 && name !== "+" && /\S/u.test(name)) return name;
  return null;
}

/** Split a chord string into tokens, "+" being the separator (a literal plus is written `plus`). */
function chordTokens(chord: string): string[] {
  const tokens = chord.split("+");
  // "ctrl++" -> ["ctrl", "", ""]: accept it as the plus key.
  if (tokens.length >= 3 && tokens[tokens.length - 1] === "" && tokens[tokens.length - 2] === "") {
    tokens.splice(tokens.length - 2, 2, "plus");
  }
  return tokens;
}

interface ParsedChord {
  modifiers: Set<ModifierName>;
  key: string;
}

function parseChord(chord: string): ParsedChord | null {
  const tokens = chordTokens(chord.trim());
  const modifiers = new Set<ModifierName>();
  let key: string | null = null;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i].trim();
    if (!token) return null;
    const modifier = MODIFIER_ALIASES[token.toLowerCase()];
    if (modifier && i < tokens.length - 1) {
      modifiers.add(modifier);
      continue;
    }
    if (i !== tokens.length - 1) return null;
    key = normaliseKeyName(token);
  }
  if (!key) return null;
  return { modifiers, key };
}

function chordString(modifiers: Set<ModifierName>, key: string, order: readonly ModifierName[]): string {
  return [...order.filter((m) => modifiers.has(m)), key].join("+");
}

/**
 * Normalise a key sequence string to the stored form ("Ctrl+Shift+P" ->
 * "ctrl+shift+p", "Cmd+K  Cmd+S" -> "meta+k meta+s"). Returns null when the
 * string is not a valid sequence.
 */
export function normalizeKey(sequence: string): string | null {
  if (typeof sequence !== "string") return null;
  const chords = sequence.trim().split(/\s+/);
  if (!chords.length || !chords[0]) return null;
  const out: string[] = [];
  for (const chord of chords) {
    const parsed = parseChord(chord);
    if (!parsed) return null;
    out.push(chordString(parsed.modifiers, parsed.key, MODIFIER_NAMES));
  }
  return out.join(" ");
}

const PHYSICAL_ORDER: readonly ModifierName[] = ["ctrl", "alt", "shift", "meta"];

/** Expand `mod` for a platform: the form compared with keyboard events. */
export function toPhysical(sequence: string, platform: Platform = currentPlatform()): string | null {
  const chords = sequence.trim().split(/\s+/);
  const out: string[] = [];
  for (const chord of chords) {
    const parsed = parseChord(chord);
    if (!parsed) return null;
    if (parsed.modifiers.delete("mod")) parsed.modifiers.add(platform === "mac" ? "meta" : "ctrl");
    out.push(chordString(parsed.modifiers, parsed.key, PHYSICAL_ORDER));
  }
  return out.join(" ");
}

/** Stored form of a physical chord: the platform's primary modifier becomes `mod`. */
export function toStored(physicalChord: string, platform: Platform = currentPlatform()): string {
  const parsed = parseChord(physicalChord);
  if (!parsed) return physicalChord;
  const primary: ModifierName = platform === "mac" ? "meta" : "ctrl";
  if (parsed.modifiers.delete(primary)) parsed.modifiers.add("mod");
  return chordString(parsed.modifiers, parsed.key, MODIFIER_NAMES);
}

/** The chords of a sequence. */
export function chordsOf(sequence: string): string[] {
  return sequence.trim().split(/\s+/);
}

/** Modifiers and key of a (normalised) chord. */
export function chordParts(chord: string): { modifiers: string[]; key: string } | null {
  const parsed = parseChord(chord);
  return parsed ? { modifiers: [...parsed.modifiers], key: parsed.key } : null;
}

// --- Keyboard events ---------------------------------------------------------------
//
// How a KeyboardEvent becomes a chord (layout aware):
//
// 1. Pure modifier presses, IME composition (`isComposing`, keyCode 229) and
//    AltGr typing are not chords. AltGr is detected with
//    `getModifierState("AltGraph")`, and on Windows also heuristically, because
//    Windows reports AltGr as Ctrl+Alt: Ctrl+Alt producing a printable
//    character other than an ASCII letter/digit is AltGr typing (AZERTY
//    AltGr+E = "€", AltGr+5 = "[").
// 2. Named keys (Enter, arrows, F-keys...) come from `event.key`; Shift and the
//    other modifiers are kept.
// 3. Numpad keys produce the character they type ("+" becomes `plus`), with
//    NumLock off they are named keys (End, ArrowDown...) and handled by 2.
// 4. The digit row is identified by `event.code` (DigitN) so that digit
//    shortcuts work on layouts where digits need Shift (AZERTY): Ctrl+"&" and
//    Ctrl+Shift+"1" both give `ctrl+1` (Shift is dropped when it was needed to
//    type the digit). On QWERTY, Ctrl+Shift+1 (key "!") stays `ctrl+shift+1`.
//    Exception: a digit-row key whose unshifted character is US punctuation
//    keeps that meaning (AZERTY "-" on the 6 key gives `ctrl+-`, so zoom out
//    works; Ctrl+Shift+6 still gives `ctrl+6`).
// 5. Letters follow the logical layout (`event.key`): Ctrl+Z is the key
//    labelled Z on AZERTY/QWERTZ/Dvorak. When `key` is not an ASCII letter
//    (Cyrillic/Greek layouts, macOS Option-modified characters such as
//    Option+A = "å", dead keys), the physical `event.code` (KeyA..KeyZ) is used.
// 6. Other printable characters:
//    - US base punctuation (, . / \ [ ] - = ` ; ') is used as is and Shift is
//      dropped, since a US layout never needs Shift to type it, so a Shift that
//      is held was needed by the layout (AZERTY "/" is Shift+":", giving `ctrl+/`).
//    - a US shifted character typed on its US key keeps Shift and becomes the
//      base character (QWERTY Ctrl+Shift+/ = "?" gives `ctrl+shift+/`).
//    - macOS Option+punctuation falls back to `event.code`.
//    - anything else is the character itself, Shift dropped (AZERTY "ù", "<",
//      "$"; German "ö"; "+" becomes `plus`). Recording and matching use the
//      same function, so such chords are always consistent on the user's layout.
// 7. Dead/Unidentified keys fall back to `event.code`.
// 8. For punctuation keys with a modifier, the US character of the physical
//    key is offered as an alternate chord, tried by the resolver only when the
//    main chord matches nothing (AZERTY Ctrl+"$" reaches `ctrl+]`).

const MODIFIER_KEYS = new Set([
  "Shift",
  "Control",
  "Alt",
  "AltGraph",
  "Meta",
  "OS",
  "Super",
  "Hyper",
  "Fn",
  "FnLock",
  "CapsLock",
  "NumLock",
  "ScrollLock",
  "Symbol",
  "SymbolLock",
]);

const EVENT_NAMED_KEYS: Record<string, string> = {
  Enter: "enter",
  Escape: "escape",
  Esc: "escape",
  Tab: "tab",
  " ": "space",
  Spacebar: "space",
  Backspace: "backspace",
  Delete: "delete",
  Del: "delete",
  Insert: "insert",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Up: "up",
  Down: "down",
  Left: "left",
  Right: "right",
  Home: "home",
  End: "end",
  PageUp: "pageup",
  PageDown: "pagedown",
};

/** `event.code` of US punctuation keys -> base character. */
const CODE_PUNCTUATION: Record<string, string> = {
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  Semicolon: ";",
  Quote: "'",
};

/** US shifted punctuation -> [its key code, base character]. */
const US_SHIFTED: Record<string, [string, string]> = {
  "<": ["Comma", ","],
  ">": ["Period", "."],
  "?": ["Slash", "/"],
  "|": ["Backslash", "\\"],
  "{": ["BracketLeft", "["],
  "}": ["BracketRight", "]"],
  _: ["Minus", "-"],
  "+": ["Equal", "="],
  "~": ["Backquote", "`"],
  ":": ["Semicolon", ";"],
  '"': ["Quote", "'"],
};

/** The subset of KeyboardEvent read by the identification (lets tests use plain objects). */
export interface KeyEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  metaKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  getModifierState?: (key: string) => boolean;
}

export type EventChord =
  | {
      kind: "chord";
      chord: string;
      /**
       * Physical-position variant for punctuation keys whose character differs
       * from the US one (AZERTY "$" on the "]" key gives `ctrl+]`). The resolver
       * uses it only when `chord` matches nothing, so keys such as Ctrl+] stay
       * reachable on layouts where "]" needs AltGr.
       */
      alternate?: string;
    }
  /** A modifier press, IME composition or an unidentifiable key. */
  | { kind: "none" }
  /** AltGr (or Windows Ctrl+Alt) producing a character: typing, never a shortcut. */
  | { kind: "altgr" };

function isPrintable(key: string): boolean {
  return [...key].length === 1;
}

/** Identify a keyboard event as a PHYSICAL chord (see the comment above). */
export function identifyEvent(event: KeyEventLike, platform: Platform = currentPlatform()): EventChord {
  const key = event.key ?? "";
  const code = event.code ?? "";
  if (!key || MODIFIER_KEYS.has(key)) return { kind: "none" };
  if (event.isComposing || event.keyCode === 229 || key === "Process") return { kind: "none" };

  const printable = isPrintable(key) && key !== " ";
  const altGraph = !!event.getModifierState?.("AltGraph");
  if (printable && altGraph) return { kind: "altgr" };
  if (
    platform === "windows" &&
    printable &&
    event.ctrlKey &&
    event.altKey &&
    !event.metaKey &&
    !/^[a-z0-9]$/i.test(key)
  ) {
    return { kind: "altgr" };
  }

  let shift = !!event.shiftKey;
  const ctrl = !!event.ctrlKey;
  const alt = !!event.altKey;
  const meta = !!event.metaKey;
  const macOption = platform === "mac" && alt;
  let name: string | null = null;

  const named = EVENT_NAMED_KEYS[key];
  const fkey = /^F([1-9]|1\d|2[0-4])$/.exec(key);
  if (named) {
    name = named;
  } else if (fkey) {
    name = `f${fkey[1]}`;
  } else if (code.startsWith("Numpad") && printable) {
    name = key === "+" ? "plus" : key.toLowerCase();
  } else if (/^Digit\d$/.test(code)) {
    const digit = code.slice(5);
    if (key === digit) {
      name = digit;
      shift = false;
    } else if (!shift && BASE_PUNCTUATION.has(key)) {
      name = key;
    } else {
      name = digit;
    }
  } else if (printable && /^[a-z]$/i.test(key)) {
    name = key.toLowerCase();
  } else if (
    /^Key[A-Z]$/.test(code) &&
    (!printable || /\p{L}/u.test(key) || macOption)
  ) {
    name = code.slice(3).toLowerCase();
  } else if (!printable) {
    // Dead, Unidentified and other non printable values.
    name = CODE_PUNCTUATION[code] ?? null;
  } else if (BASE_PUNCTUATION.has(key)) {
    name = key;
    shift = false;
  } else if (shift && US_SHIFTED[key]?.[0] === code) {
    name = US_SHIFTED[key][1];
  } else if (macOption && CODE_PUNCTUATION[code]) {
    name = CODE_PUNCTUATION[code];
  } else if (key === "+") {
    name = "plus";
    shift = false;
  } else {
    name = key.toLowerCase();
    shift = false;
  }
  if (!name) return { kind: "none" };

  const build = (key: string, withShift: boolean) => {
    const modifiers: string[] = [];
    if (ctrl) modifiers.push("ctrl");
    if (alt) modifiers.push("alt");
    if (withShift) modifiers.push("shift");
    if (meta) modifiers.push("meta");
    return [...modifiers, key].join("+");
  };
  const chord = build(name, shift);
  const positional = CODE_PUNCTUATION[code];
  const alternate = positional && (ctrl || alt || meta) ? build(positional, !!event.shiftKey) : undefined;
  return alternate && alternate !== chord ? { kind: "chord", chord, alternate } : { kind: "chord", chord };
}

// --- Display -----------------------------------------------------------------------

const MAC_KEY_GLYPHS: Record<string, string> = {
  enter: "↩",
  escape: "⎋",
  tab: "⇥",
  backspace: "⌫",
  delete: "⌦",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  home: "↖",
  end: "↘",
  pageup: "⇞",
  pagedown: "⇟",
  plus: "+",
};

/**
 * Label of a key sequence. `label` translates the named keys and modifiers
 * (`key.<name>`, e.g. `key.ctrl`, `key.enter`); untranslated names fall back
 * to a capitalised English label.
 */
export function formatSequence(
  sequence: string,
  platform: Platform,
  label: (name: string) => string | undefined = () => undefined,
): string {
  const normalised = normalizeKey(sequence);
  if (!normalised) return sequence;
  const physical = toPhysical(normalised, platform)!;
  return chordsOf(physical)
    .map((chord) => {
      const { modifiers, key } = chordParts(chord)!;
      const keyLabel = (() => {
        if (platform === "mac" && MAC_KEY_GLYPHS[key]) return MAC_KEY_GLYPHS[key];
        if (key === "plus") return "+";
        if (NAMED_KEYS.has(key)) return label(key) ?? key[0].toUpperCase() + key.slice(1);
        return key.toUpperCase();
      })();
      if (platform === "mac") {
        const glyphs: Record<string, string> = { ctrl: "⌃", alt: "⌥", shift: "⇧", meta: "⌘" };
        return ["ctrl", "alt", "shift", "meta"]
          .filter((m) => modifiers.includes(m))
          .map((m) => glyphs[m])
          .join("") + keyLabel;
      }
      const names = ["ctrl", "alt", "shift", "meta"]
        .filter((m) => modifiers.includes(m))
        .map((m) => {
          const id = m === "meta" ? `meta.${platform}` : m;
          return label(id) ?? (m === "meta" ? (platform === "windows" ? "Win" : "Super") : m[0].toUpperCase() + m.slice(1));
        });
      return [...names, keyLabel].join("+");
    })
    .join(" ");
}
