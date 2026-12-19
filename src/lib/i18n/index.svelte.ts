/**
 * Internationalisation.
 *
 * Each module owns one namespace file per locale:
 *   src/lib/i18n/locales/<locale>/<namespace>.ts
 * exporting a flat `Record<string, string>` as default. Keys are addressed as
 * `<namespace>.<key>`, e.g. `t("core.cmd.file.save")`.
 * Placeholders use `{name}` and are filled from the `params` argument.
 *
 * `t()` is reactive: templates re-render when the locale changes.
 */
export type Locale = "en" | "fr";

export const locales: { id: Locale; name: string }[] = [
  { id: "en", name: "English" },
  { id: "fr", name: "Français" },
];

type Dictionary = Record<string, Record<string, string>>;

const modules = import.meta.glob<{ default: Record<string, string> }>("./locales/*/*.ts", { eager: true });

const dictionaries: Record<string, Dictionary> = {};
for (const [file, module] of Object.entries(modules)) {
  const match = /\.\/locales\/([^/]+)\/([^/]+)\.ts$/.exec(file);
  if (!match) continue;
  const [, locale, namespace] = match;
  (dictionaries[locale] ??= {})[namespace] = module.default;
}

let current = $state<Locale>("en");

export function detectSystemLocale(): Locale {
  const language = (globalThis.navigator?.language ?? "en").toLowerCase();
  return language.startsWith("fr") ? "fr" : "en";
}

export function setLocale(locale: Locale | "system"): void {
  current = locale === "system" ? detectSystemLocale() : locale;
  if (typeof document !== "undefined") document.documentElement.lang = current;
}

export function getLocale(): Locale {
  return current;
}

function lookup(locale: string, key: string): string | undefined {
  const dot = key.indexOf(".");
  if (dot < 0) return undefined;
  return dictionaries[locale]?.[key.slice(0, dot)]?.[key.slice(dot + 1)];
}

/** Translate a key. Falls back to English, then to the key itself. */
export function t(key: string, params?: Record<string, string | number>): string {
  const template = lookup(current, key) ?? lookup("en", key) ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );
}

/** True when a key exists in the English dictionary (used by tests). */
export function hasTranslation(key: string, locale: Locale = "en"): boolean {
  return lookup(locale, key) !== undefined;
}

/** All keys of a locale, as `<namespace>.<key>` (used by tests to compare locales). */
export function allKeys(locale: Locale): string[] {
  return Object.entries(dictionaries[locale] ?? {}).flatMap(([namespace, entries]) =>
    Object.keys(entries).map((key) => `${namespace}.${key}`),
  );
}
