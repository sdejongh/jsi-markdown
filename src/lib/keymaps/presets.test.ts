import { describe, expect, it } from "vitest";
import type { KeymapPreset } from "../core/types";
import { CORE_COMMAND_IDS, EDITOR_COMMAND_IDS } from "../editor/command-ids";
import { chordParts, chordsOf, normalizeKey, toPhysical, type Platform } from "./keys";
import { PRESET_TABLES, SHARED_SEQUENCES, VIM_CTRL_KEYS, presetDefaults } from "./presets";
import { computeBindings } from "./state.svelte";

const ALL_IDS = new Set<string>([...EDITOR_COMMAND_IDS, ...CORE_COMMAND_IDS]);
const PRESETS = Object.keys(PRESET_TABLES) as KeymapPreset[];
const PLATFORMS: Platform[] = ["linux", "windows", "mac"];

describe("preset tables", () => {
  it("only reference existing command ids", () => {
    for (const preset of PRESETS) {
      for (const id of Object.keys(PRESET_TABLES[preset])) expect(ALL_IDS, `${preset}: ${id}`).toContain(id);
    }
  });

  it("list every command id (bound, or deliberately unbound with [])", () => {
    for (const preset of PRESETS) {
      for (const id of ALL_IDS) expect(Object.keys(PRESET_TABLES[preset]), `${preset}: ${id}`).toContain(id);
    }
  });

  it("bind every command of the default preset except the documented ones", () => {
    const unbound = [...presetDefaults("vscode", "linux")].filter(([, keys]) => !keys.length).map(([id]) => id);
    expect(unbound.sort()).toEqual(
      ["app.about", "app.mcp.toggle", "view.collapseOutline", "view.expandOutline", "export.docx", "export.epub", "export.html", "export.odt", "export.pdf"].sort(),
    );
  });

  it("use normalised sequences", () => {
    for (const preset of PRESETS) {
      for (const platform of PLATFORMS) {
        for (const [id, keys] of presetDefaults(preset, platform)) {
          for (const key of keys) expect(normalizeKey(key), `${preset}/${platform}: ${id} "${key}"`).toBe(key);
        }
      }
    }
  });

  it("never bind the same sequence twice, except the documented shared ones", () => {
    for (const preset of PRESETS) {
      for (const platform of PLATFORMS) {
        const { compiled } = computeBindings(preset, {}, platform);
        for (const [physical, candidates] of compiled.exact) {
          const commands = candidates.map((c) => c.command);
          if (commands.length < 2) continue;
          const shared = SHARED_SEQUENCES.find(
            (entry) => entry.preset === preset && toPhysical(entry.key, platform) === physical,
          );
          expect(shared, `${preset}/${platform}: "${physical}" -> ${commands.join(", ")}`).toBeDefined();
          expect([...commands].sort()).toEqual([...shared!.commands].sort());
        }
      }
    }
  });

  it("never use a complete binding as the prefix of another one", () => {
    for (const preset of PRESETS) {
      for (const platform of PLATFORMS) {
        const { compiled } = computeBindings(preset, {}, platform);
        for (const prefix of compiled.prefixes) {
          expect(compiled.exact.has(prefix), `${preset}/${platform}: "${prefix}"`).toBe(false);
        }
      }
    }
  });

  it("avoid Ctrl+Alt+symbol (AltGr) chords on Windows and Linux", () => {
    for (const preset of PRESETS) {
      for (const platform of ["windows", "linux"] as Platform[]) {
        for (const [id, keys] of presetDefaults(preset, platform)) {
          for (const key of keys) {
            for (const chord of chordsOf(toPhysical(key, platform)!)) {
              const { modifiers, key: name } = chordParts(chord)!;
              const altGr = modifiers.includes("ctrl") && modifiers.includes("alt") && [...name].length === 1 && !/[a-z]/.test(name);
              expect(altGr, `${preset}/${platform}: ${id} "${key}"`).toBe(false);
            }
          }
        }
      }
    }
  });

  it("keep Markdown commands reachable on AZERTY (no mod+shift+digit/punctuation)", () => {
    for (const preset of ["vscode", "sublime", "jetbrains", "vim"] as KeymapPreset[]) {
      for (const [id, keys] of presetDefaults(preset, "linux")) {
        if (!/^(format|insert)\./.test(id)) continue;
        for (const key of keys) {
          for (const chord of chordsOf(key)) {
            const { modifiers, key: name } = chordParts(chord)!;
            const bad = modifiers.includes("shift") && [...name].length === 1 && !/[a-z]/.test(name);
            expect(bad, `${preset}: ${id} "${key}"`).toBe(false);
          }
        }
      }
    }
  });

  it("give every bound command at least one binding typeable on AZERTY", () => {
    // Unreachable on AZERTY: Shift + a key whose US character needs Shift there
    // (digits, and / . - , ; ' are shifted or on the digit row). [ ] \ ` are
    // reached by key position, = and + on their own key.
    const unreachable = (chord: string) => {
      const { modifiers, key } = chordParts(chord)!;
      return modifiers.includes("shift") && /^[0-9/.\-,;']$/.test(key);
    };
    const exceptions = new Set<string>([]);
    for (const preset of PRESETS) {
      for (const [id, keys] of presetDefaults(preset, "linux")) {
        if (!keys.length || exceptions.has(`${preset}:${id}`)) continue;
        const ok = keys.some((key) => !chordsOf(key).some(unreachable));
        expect(ok, `${preset}: ${id} ${JSON.stringify(keys)}`).toBe(true);
      }
    }
  });

  it("vim: the Ctrl chords Vim uses in the editor are known (yielded to Vim while it has focus)", () => {
    // Taken from the default keymap of @replit/codemirror-vim (<C-x> entries).
    expect(VIM_CTRL_KEYS).toEqual(expect.arrayContaining(["a", "b", "d", "e", "f", "o", "r", "u", "v", "w", "x", "y", "["]));
  });

  it("table-driven presets agree on the VS Code real defaults they share", () => {
    const linux = presetDefaults("vscode", "linux");
    expect(linux.get("file.save")).toEqual(["mod+s"]);
    expect(linux.get("app.commandPalette")).toEqual(["mod+shift+p", "f1"]);
    expect(linux.get("edit.moveLineUp")).toEqual(["alt+up"]);
    expect(linux.get("edit.addCursorAbove")).toEqual(["alt+shift+up"]);
    expect(presetDefaults("vscode", "windows").get("edit.addCursorAbove")).toEqual(["ctrl+alt+up"]);
    expect(presetDefaults("vscode", "mac").get("edit.replace")).toEqual(["alt+meta+f"]);
    expect(presetDefaults("sublime", "linux").get("edit.moveLineUp")).toEqual(["ctrl+shift+up"]);
    expect(presetDefaults("jetbrains", "linux").get("edit.copyLineDown")).toEqual(["mod+d"]);
    expect(presetDefaults("emacs", "mac").get("file.save")).toEqual(["ctrl+x ctrl+s"]);
  });
});
