import { describe, expect, it } from "vitest";
import { scopeCss } from "./scope-css";

const S = ".jsi-preview";

describe("scopeCss", () => {
  it("prefixes every selector", () => {
    expect(scopeCss("h1, .markdown-body p { color: red }", S)).toBe(`${S} h1,${S} .markdown-body p{ color: red }\n`);
  });

  it("maps html/body/:root to the preview itself", () => {
    expect(scopeCss("body{background:#fff}\n:root{--x:1}\nbody h1{margin:0}", S)).toBe(
      `${S}{background:#fff}\n${S}{--x:1}\n${S} h1{margin:0}\n`,
    );
  });

  it("recurses into @media and keeps @font-face/@keyframes", () => {
    const out = scopeCss("@media (min-width:1px){a{color:red}} @keyframes k{from{opacity:0}to{opacity:1}} @font-face{font-family:X;src:local(X)}", S);
    expect(out).toContain(`@media (min-width:1px){${S} a{color:red}\n}`);
    expect(out).toContain("@keyframes k{from{opacity:0}to{opacity:1}}");
    expect(out).toContain("@font-face{font-family:X;src:local(X)}");
  });

  it("drops @import and remote url()", () => {
    const out = scopeCss('@import url("https://evil.example/x.css");\na{background:url(https://evil.example/p.png) , url(data:image/png;base64,AA)}', S);
    expect(out).not.toContain("@import");
    expect(out).not.toContain("evil.example");
    expect(out).toContain("data:image/png");
  });

  it("neutralises position:fixed and ignores comments and garbage", () => {
    const out = scopeCss("/* c */ .x{position: fixed;top:0} }}} {{", S);
    expect(out).toContain("position:absolute");
    expect(out).not.toContain("fixed");
  });

  it("keeps commas inside :is() / :not()", () => {
    expect(scopeCss(":is(h1,h2) a{x:y}", S)).toBe(`${S} :is(h1,h2) a{x:y}\n`);
  });
});
