/** The Markdown -> sanitised HTML pipeline. Loaded lazily by `index.ts` (markdown-it is not in the main chunk). */
import MarkdownItImpl, { type MarkdownIt } from "markdown-it";
import deflist from "markdown-it-deflist";
import { full as emojiFull } from "markdown-it-emoji";
import footnote from "markdown-it-footnote";
import githubAlerts from "markdown-it-github-alerts";
import { getLocale, t } from "../i18n/index.svelte";
import { ensureLanguages } from "./highlight";
import { restoreTrusted } from "./html";
import { loadKatex, mathPlugin, mayContainMath } from "./math";
import {
  alertRender,
  fenceLanguage,
  fencePlugin,
  frontMatterPlugin,
  headingsPlugin,
  newEnv,
  sourceMapPlugin,
  taskListPlugin,
} from "./plugins";
import { sanitizeHtml } from "./sanitize";
import type { RenderOptions, RenderResult } from "./index";

export const DEFAULT_OPTIONS: RenderOptions = {
  math: true,
  mermaid: true,
  emoji: true,
  footnotes: true,
  callouts: true,
  toc: true,
  breaks: false,
  linkify: true,
  typographer: false,
  sourceMap: false,
  mathOutput: "htmlAndMathml",
  resolveUrl: null,
};

const LINKIFY_TLDS = [
  "com", "org", "net", "edu", "gov", "int", "info", "biz", "io", "dev", "app", "ai", "co", "eu", "fr", "de",
  "uk", "be", "ch", "nl", "es", "it", "pt", "se", "no", "dk", "fi", "pl", "ru", "us", "ca", "au", "jp", "cn",
  "in", "br", "mx", "ar", "tv", "me", "xyz", "online", "site", "tech", "cloud", "blog", "wiki", "page",
];

const parsers = new Map<string, MarkdownIt>();

function createParser(o: RenderOptions): MarkdownIt {
  const md = new MarkdownItImpl({ html: true, linkify: o.linkify, typographer: o.typographer, breaks: o.breaks });

  if (o.linkify) {
    // Bare domains ("example.com") are linked, but file names such as README.md or main.py are not:
    // only a curated list of TLDs is recognised.
    md.linkify.set({ fuzzyLink: true }).tlds(LINKIFY_TLDS, false);
  }
  md.use(frontMatterPlugin);
  if (o.math) md.use(mathPlugin, { output: o.mathOutput, sourceMap: o.sourceMap });
  if (o.emoji) md.use(emojiFull, { shortcuts: {} });
  if (o.footnotes) md.use(footnote);
  md.use(deflist);
  if (o.callouts) {
    md.use(githubAlerts, {
      titles: {
        note: t("markdown.callout.note"),
        tip: t("markdown.callout.tip"),
        important: t("markdown.callout.important"),
        warning: t("markdown.callout.warning"),
        caution: t("markdown.callout.caution"),
      },
    });
  }
  md.use(taskListPlugin);
  md.use(headingsPlugin, { toc: o.toc });
  md.use(fencePlugin, { mermaid: o.mermaid, math: o.math, mathOutput: o.mathOutput, sourceMap: o.sourceMap });
  if (o.callouts) md.use(alertRender);
  if (o.sourceMap) md.use(sourceMapPlugin);
  return md;
}

function getParser(o: RenderOptions): MarkdownIt {
  const key = [
    o.math, o.mermaid, o.emoji, o.footnotes, o.callouts, o.toc, o.breaks, o.linkify, o.typographer,
    o.sourceMap, o.mathOutput, getLocale(),
  ].join("|");
  let md = parsers.get(key);
  if (!md) {
    if (parsers.size >= 8) parsers.delete(parsers.keys().next().value as string);
    md = createParser(o);
    parsers.set(key, md);
  }
  return md;
}

const FENCE_LANG = /^[ \t>]*(?:`{3,}|~{3,})[ \t]*([\w+#.-]+)/gm;

function fenceLanguages(source: string): Set<string> {
  const langs = new Set<string>();
  if (!source.includes("```") && !source.includes("~~~")) return langs;
  for (const match of source.matchAll(FENCE_LANG)) {
    const lang = fenceLanguage(match[1]);
    if (lang && lang !== "mermaid" && lang !== "math") langs.add(lang);
  }
  return langs;
}

async function parseFrontMatter(yamlText: string): Promise<Record<string, unknown> | null> {
  try {
    const { parse } = await import("yaml");
    const value: unknown = parse(yamlText, { maxAliasCount: 100 });
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function render(source: string, partial: Partial<RenderOptions> = {}): Promise<RenderResult> {
  const options: RenderOptions = { ...DEFAULT_OPTIONS, ...partial };
  const loads: Promise<void>[] = [ensureLanguages(fenceLanguages(source))];
  if (options.math && mayContainMath(source)) loads.push(loadKatex());
  await Promise.all(loads);

  const env = newEnv();
  const raw = getParser(options).render(source, env);
  const html = restoreTrusted(sanitizeHtml(raw, options.resolveUrl), env.trusted, env.trustNonce);
  const frontMatter = env.frontMatterYaml !== null ? await parseFrontMatter(env.frontMatterYaml) : null;

  const fmTitle = frontMatter?.title;
  const title =
    typeof fmTitle === "string" && fmTitle.trim() !== ""
      ? fmTitle.trim()
      : typeof fmTitle === "number"
        ? String(fmTitle)
        : env.firstH1;
  return { html, frontMatter, outline: env.outline, title: title || null };
}
