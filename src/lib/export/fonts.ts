import { toBase64 } from "./images";

/**
 * KaTeX fonts for self-contained exports. The woff2 files are the same assets the
 * preview already bundles (`$lib/markdown/css.ts`): their URLs are resolved lazily
 * and the bytes are fetched from the app's own origin only when a document with
 * math is exported, so the bundle does not carry a second copy of the fonts.
 * Only the faces the formulas use are embedded.
 */
const fontUrls = import.meta.glob<string>("/node_modules/katex/dist/fonts/*.woff2", {
  query: "?url",
  import: "default",
});

interface FontSpec {
  file: string;
  family: string;
  weight: "normal" | "bold";
  style: "normal" | "italic";
}

function spec(file: string, family: string, weight: "normal" | "bold" = "normal", style: "normal" | "italic" = "normal"): FontSpec {
  return { file: `${file}.woff2`, family, weight, style };
}

/** Every KaTeX face, keyed by the file name without extension. */
const FACES: Record<string, FontSpec> = Object.fromEntries(
  [
    spec("KaTeX_AMS-Regular", "KaTeX_AMS"),
    spec("KaTeX_Caligraphic-Bold", "KaTeX_Caligraphic", "bold"),
    spec("KaTeX_Caligraphic-Regular", "KaTeX_Caligraphic"),
    spec("KaTeX_Fraktur-Bold", "KaTeX_Fraktur", "bold"),
    spec("KaTeX_Fraktur-Regular", "KaTeX_Fraktur"),
    spec("KaTeX_Main-Bold", "KaTeX_Main", "bold"),
    spec("KaTeX_Main-BoldItalic", "KaTeX_Main", "bold", "italic"),
    spec("KaTeX_Main-Italic", "KaTeX_Main", "normal", "italic"),
    spec("KaTeX_Main-Regular", "KaTeX_Main"),
    spec("KaTeX_Math-BoldItalic", "KaTeX_Math", "bold", "italic"),
    spec("KaTeX_Math-Italic", "KaTeX_Math", "normal", "italic"),
    spec("KaTeX_SansSerif-Bold", "KaTeX_SansSerif", "bold"),
    spec("KaTeX_SansSerif-Italic", "KaTeX_SansSerif", "normal", "italic"),
    spec("KaTeX_SansSerif-Regular", "KaTeX_SansSerif"),
    spec("KaTeX_Script-Regular", "KaTeX_Script"),
    spec("KaTeX_Size1-Regular", "KaTeX_Size1"),
    spec("KaTeX_Size2-Regular", "KaTeX_Size2"),
    spec("KaTeX_Size3-Regular", "KaTeX_Size3"),
    spec("KaTeX_Size4-Regular", "KaTeX_Size4"),
    spec("KaTeX_Typewriter-Regular", "KaTeX_Typewriter"),
  ].map((face) => [face.file.replace(/\.woff2$/, ""), face]),
);

/** True when the HTML contains KaTeX's visual (non MathML-only) output. */
export function hasKatexHtml(html: string): boolean {
  return html.includes('class="katex-html"');
}

/**
 * The KaTeX faces needed to display the given rendered HTML, judged from the
 * classes KaTeX puts on its output (see the font rules of katex.css). The
 * detection is deliberately generous: an unneeded face costs a few kB, a missing
 * one breaks a formula.
 */
export function usedFontFaces(html: string): string[] {
  if (!hasKatexHtml(html)) return [];
  const classes = new Set<string>();
  for (const match of html.matchAll(/class="([^"]*)"/g)) {
    for (const token of match[1].split(/\s+/)) if (token) classes.add(token);
  }
  const has = (...names: string[]) => names.some((n) => classes.has(n));
  const used = new Set<string>(["KaTeX_Main-Regular"]);
  if (has("mathnormal", "boldsymbol")) used.add("KaTeX_Math-Italic");
  if (has("boldsymbol")) used.add("KaTeX_Math-BoldItalic");
  if (has("mathbf", "textbf", "mathboldfrak", "mathboldsf", "textboldsf")) {
    used.add("KaTeX_Main-Bold");
    used.add("KaTeX_Main-BoldItalic");
  }
  if (has("mathit", "textit", "mathsfit", "mathitsf", "textitsf")) {
    used.add("KaTeX_Main-Italic");
    used.add("KaTeX_Main-BoldItalic");
  }
  if (has("amsrm", "mathbb", "textbb")) used.add("KaTeX_AMS-Regular");
  if (has("mathcal")) {
    used.add("KaTeX_Caligraphic-Regular");
    used.add("KaTeX_Caligraphic-Bold");
  }
  if (has("mathfrak", "textfrak", "mathboldfrak", "textboldfrak")) {
    used.add("KaTeX_Fraktur-Regular");
    used.add("KaTeX_Fraktur-Bold");
  }
  if (has("mathscr", "textscr")) used.add("KaTeX_Script-Regular");
  if (has("mathsf", "textsf", "mathboldsf", "textboldsf", "mathitsf", "mathsfit", "textitsf")) {
    used.add("KaTeX_SansSerif-Regular");
    used.add("KaTeX_SansSerif-Bold");
    used.add("KaTeX_SansSerif-Italic");
  }
  if (has("mathtt", "texttt")) used.add("KaTeX_Typewriter-Regular");
  for (const n of [1, 2, 3, 4]) {
    if (has(`size${n}`, `delim-size${n}`, `reset-size${n}`) && has("delimsizing", "delim-size1", "delim-size4")) {
      used.add(`KaTeX_Size${n}-Regular`);
    }
  }
  if (has("op-symbol", "large-op", "small-op")) {
    used.add("KaTeX_Size1-Regular");
    used.add("KaTeX_Size2-Regular");
  }
  // Stretchy delimiters and large radicals are built from the Size faces too.
  if (has("sqrt", "stretchy", "delimcenter") && !has("delimsizing")) {
    used.add("KaTeX_Size1-Regular");
    used.add("KaTeX_Size4-Regular");
  }
  return [...used].filter((name) => name in FACES).sort();
}

async function fontData(name: string): Promise<string | null> {
  const loader = fontUrls[`/node_modules/katex/dist/fonts/${name}.woff2`];
  if (!loader) return null;
  try {
    const response = await fetch(await loader());
    if (!response.ok) return null;
    return `data:font/woff2;base64,${toBase64(new Uint8Array(await response.arrayBuffer()))}`;
  } catch {
    return null; // the formula falls back to the system math font rather than failing the export
  }
}

/** `@font-face` rules embedding the given faces (see `usedFontFaces`) as data URIs. */
export async function embeddedFontCss(names: string[]): Promise<string> {
  const rules = await Promise.all(
    names.map(async (name) => {
      const face = FACES[name];
      const data = await fontData(name);
      return data
        ? `@font-face{font-family:"${face.family}";src:url("${data}") format("woff2");font-weight:${face.weight};font-style:${face.style};font-display:block}`
        : "";
    }),
  );
  return rules.filter(Boolean).join("\n");
}
