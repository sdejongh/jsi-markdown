import { describe, expect, it } from "vitest";
import { buildLiveThemeCss } from "./theme-bridge";

const THEME = `
/* comment with { braces } */
.markdown-body { color-scheme: dark; --md-bg: #282a36; --md-font: "A;B", serif; max-width: 40em; }
.markdown-body[data-scheme="dark"] { --md-bg: #000; }
.markdown-body h2 { color: #ff79c6; margin-top: 2em; border-bottom: 1px solid red; }
.markdown-body h1,
.markdown-body h3 { font-family: var(--md-font-heading); }
.markdown-body strong { color: orange; background: url(https://example.com/x.png); }
.markdown-body a:hover { color: blue; }
.markdown-body table td { color: red; }
.other h2 { color: green; }
@media print { .markdown-body h2 { color: black; } }
`;

describe("buildLiveThemeCss", () => {
  const css = buildLiveThemeCss(THEME);

  it("copies root variables to the host and drops layout declarations", () => {
    expect(css).toContain(`.jsi-live-theme{color-scheme:dark;--md-bg:#282a36;--md-font:"A;B", serif}`);
    expect(css).toContain(`.jsi-live-theme[data-scheme="dark"]{--md-bg:#000}`);
    expect(css).not.toContain("max-width");
  });

  it("redefines the application tokens from the theme variables", () => {
    expect(css).toContain("--editor-bg:var(--md-bg)");
    expect(css).toContain("--syntax-link:var(--md-link)");
  });

  it("maps simple element rules to live classes, text properties only", () => {
    expect(css).toContain(".jsi-live-theme .cm-lp-root .cm-line.cm-lp-h2{color:#ff79c6;border-bottom:1px solid red}");
    expect(css).toContain(".jsi-live-theme .cm-lp-root .cm-line.cm-lp-h2 span:not(.cm-lp-link):not(.cm-lp-inline-code){color:inherit}");
    expect(css).toContain(".jsi-live-theme .cm-lp-root .cm-line.cm-lp-h1{font-family:var(--md-font-heading)}");
    expect(css).toContain(".jsi-live-theme .cm-lp-root .cm-line.cm-lp-h3{font-family:var(--md-font-heading)}");
    expect(css).toContain(".jsi-live-theme .cm-lp-root .cm-lp-link:hover{color:blue}");
    expect(css).not.toContain("margin-top");
  });

  it("drops resource-loading values, unknown selectors and at-rules", () => {
    expect(css).toContain(".jsi-live-theme .cm-lp-root .cm-lp-strong{color:orange}");
    expect(css).not.toContain("url(");
    expect(css).not.toContain("green");
    expect(css).not.toContain("black");
    expect(css).not.toContain("td");
  });
});
