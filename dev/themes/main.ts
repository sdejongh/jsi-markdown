import { renderDocument, enhance, getBaseCss } from "/src/lib/markdown";
import { loadThemeCss, renderThemes, themeBackground } from "/src/lib/themes";
import { sample } from "./sample";

const params = new URLSearchParams(location.search);
let themeId = params.get("theme") ?? "github";
let scheme: "light" | "dark" = params.get("scheme") === "dark" ? "dark" : "light";
let narrow = params.get("width") === "narrow";

const bar = document.getElementById("bar")!;
const pane = document.getElementById("pane")!;
const doc = document.getElementById("doc")!;
const style = document.createElement("style");
document.head.append(style);

async function renderContent(): Promise<void> {
  const result = await renderDocument(sample, { theme: scheme, sourceMap: false });
  doc.innerHTML = result.element.innerHTML;
  result.dispose();
  await enhance(doc, { theme: scheme });
}

async function apply(rerender = false): Promise<void> {
  const [base, css] = await Promise.all([getBaseCss(), loadThemeCss(themeId)]);
  style.textContent = `${base}\n${css}`;
  doc.dataset.scheme = scheme;
  pane.style.background = themeBackground(themeId, scheme);
  pane.classList.toggle("narrow", narrow);
  if (rerender) await renderContent();
  for (const b of bar.querySelectorAll("button")) {
    const k = b.dataset.k!;
    b.setAttribute("aria-pressed", String(k === `t:${themeId}` || k === `s:${scheme}` || k === (narrow ? "w:narrow" : "w:wide")));
  }
}

function button(label: string, key: string, onClick: () => void): void {
  const b = document.createElement("button");
  b.textContent = label;
  b.dataset.k = key;
  b.onclick = onClick;
  bar.append(b);
}
for (const t of renderThemes) button(t.name, `t:${t.id}`, () => { themeId = t.id; void apply(); });
bar.append(Object.assign(document.createElement("span"), { className: "sep" }));
button("light", "s:light", () => { scheme = "light"; void apply(true); });
button("dark", "s:dark", () => { scheme = "dark"; void apply(true); });
bar.append(Object.assign(document.createElement("span"), { className: "sep" }));
button("narrow", "w:narrow", () => { narrow = true; void apply(); });
button("wide", "w:wide", () => { narrow = false; void apply(); });
bar.append(Object.assign(document.createElement("span"), { className: "sep" }));
button("print", "p", () => window.print());

await renderContent();
await apply();
(window as unknown as { setView(t: string, s: "light" | "dark", n: boolean): Promise<void> }).setView = async (t, s, n) => {
  themeId = t;
  const changed = s !== scheme;
  scheme = s;
  narrow = n;
  await apply(changed);
};
/** Scroll to the h2 whose text contains `text` (used for visual checks). */
(window as unknown as { go(text: string): void }).go = (text) => {
  const h = [...doc.querySelectorAll("h2")].find((e) => e.textContent?.includes(text));
  if (h) pane.scrollTop = (h as HTMLElement).offsetTop - 50;
};
