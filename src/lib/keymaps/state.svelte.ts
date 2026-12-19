/**
 * Reactive state of the keymaps module: effective bindings (preset + user
 * overrides), pending sequence and modal status.
 */
import { settings } from "../core/settings.svelte";
import type { KeymapPreset } from "../core/types";
import { chordsOf, currentPlatform, normalizeKey, toPhysical, type Platform } from "./keys";
import { presetDefaults } from "./presets";
import type { Candidate, CompiledBindings } from "./resolver";

export interface ResolvedBinding {
  command: string;
  /** Normalised key sequence. */
  key: string;
  source: "preset" | "user";
}

export interface EffectiveBindings {
  list: ResolvedBinding[];
  byCommand: Map<string, ResolvedBinding[]>;
  compiled: CompiledBindings;
  defaults: Map<string, string[]>;
}

/** Normalise and de-duplicate a list of sequences, dropping invalid ones. */
export function normalizeKeys(keys: unknown): string[] {
  if (!Array.isArray(keys)) return [];
  const out: string[] = [];
  for (const key of keys) {
    const normalised = typeof key === "string" ? normalizeKey(key) : null;
    if (normalised && !out.includes(normalised)) out.push(normalised);
  }
  return out;
}

/** Effective bindings of a preset with overrides applied (pure). */
export function computeBindings(
  preset: KeymapPreset,
  overrides: Record<string, unknown>,
  platform: Platform,
): EffectiveBindings {
  const defaults = presetDefaults(preset, platform);
  const list: ResolvedBinding[] = [];
  const byCommand = new Map<string, ResolvedBinding[]>();
  const commands = new Set([...defaults.keys(), ...Object.keys(overrides)]);
  for (const command of commands) {
    const user = Object.hasOwn(overrides, command);
    const keys = user ? normalizeKeys(overrides[command]) : normalizeKeys(defaults.get(command));
    const bindings = keys.map((key): ResolvedBinding => ({ command, key, source: user ? "user" : "preset" }));
    byCommand.set(command, bindings);
    list.push(...bindings);
  }
  const exact = new Map<string, Candidate[]>();
  const prefixes = new Set<string>();
  for (const binding of list) {
    const physical = toPhysical(binding.key, platform);
    if (!physical) continue;
    const entry = exact.get(physical) ?? [];
    entry.push({ command: binding.command, key: binding.key, source: binding.source });
    exact.set(physical, entry);
    const chords = chordsOf(physical);
    for (let i = 1; i < chords.length; i++) prefixes.add(chords.slice(0, i).join(" "));
  }
  return { list, byCommand, compiled: { exact, prefixes }, defaults };
}

let cacheKey = "";
let cache: EffectiveBindings | null = null;

/**
 * Effective bindings for the current settings. Reading it from a reactive
 * context (template, effect) subscribes to `settings.value.keybindings`; the
 * computation itself is cached until the settings or platform change.
 */
export function effectiveBindings(): EffectiveBindings {
  const { preset, overrides } = settings.value.keybindings;
  const platform = currentPlatform();
  const key = `${platform}\n${preset}\n${JSON.stringify(overrides ?? {})}`;
  if (cache && key === cacheKey) return cache;
  cacheKey = key;
  cache = computeBindings(preset, $state.snapshot(overrides ?? {}) as Record<string, unknown>, platform);
  return cache;
}

// --- Pending sequence and modal status ---------------------------------------------------

export type ModalMode = "normal" | "insert" | "visual" | "visualLine" | "visualBlock" | "replace" | "mark";

class KeymapStatus {
  pending = $state<string | null>(null);
  modal = $state<ModalMode | null>(null);
}

export const status = new KeymapStatus();
