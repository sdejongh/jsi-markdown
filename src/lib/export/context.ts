/** Builds the `ExportContext` shared by every exporter. */
import { settings } from "../core/settings.svelte";
import { getLocale } from "../i18n/index.svelte";
import { detectFrontMatter } from "../markdown/frontmatter";
import { extractOutline } from "../markdown";
import { DEFAULT_THEME_ID, renderThemes } from "../themes";
import { createImageLoader } from "./images";
import type { ExportOptions, ExportSource } from "./index";
import type { ExportContext } from "./types";

async function parseFrontMatter(source: string): Promise<Record<string, unknown> | null> {
  const block = detectFrontMatter(source);
  if (!block) return null;
  try {
    const { parse } = await import("yaml");
    const value: unknown = parse(block.yaml, { maxAliasCount: 100 });
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function scalar(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  return null;
}

function authorOf(frontMatter: Record<string, unknown> | null): string | null {
  if (!frontMatter) return null;
  for (const key of ["author", "authors"]) {
    const value = frontMatter[key];
    if (Array.isArray(value)) {
      const names = value
        .map((item) =>
          item !== null && typeof item === "object" ? scalar((item as Record<string, unknown>).name) : scalar(item),
        )
        .filter((name): name is string => name !== null);
      if (names.length) return names.join(", ");
    } else {
      const name = scalar(value);
      if (name) return name;
    }
  }
  return null;
}

const LANG_TAG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

/** The theme id to use and the scheme it is rendered in (light-only and dark-only themes keep their scheme). */
export function resolveTheme(options: ExportOptions): { themeId: string; scheme: "light" | "dark" } {
  const requested = options.theme ?? settings.value.export.theme ?? settings.value.preview.theme;
  const theme = renderThemes.find((th) => th.id === requested) ?? renderThemes.find((th) => th.id === DEFAULT_THEME_ID);
  const themeId = theme?.id ?? DEFAULT_THEME_ID;
  return { themeId, scheme: theme && theme.scheme !== "auto" ? theme.scheme : "light" };
}

export async function buildContext(source: ExportSource, options: ExportOptions = {}): Promise<ExportContext> {
  const markdown = source.markdown.replace(/\r\n?/g, "\n");
  const frontMatter = await parseFrontMatter(markdown);
  const title =
    options.title?.trim() ||
    scalar(frontMatter?.title) ||
    extractOutline(markdown).find((item) => item.level === 1)?.text.trim() ||
    source.name.trim() ||
    "Untitled";
  const lang = scalar(frontMatter?.lang) ?? scalar(frontMatter?.language);
  return {
    markdown,
    title,
    author: authorOf(frontMatter),
    date: scalar(frontMatter?.date),
    lang: lang && LANG_TAG.test(lang) ? lang : getLocale(),
    frontMatter,
    baseDir: source.baseDir,
    ...resolveTheme(options),
    options,
    loadImage: createImageLoader(source.baseDir),
  };
}
