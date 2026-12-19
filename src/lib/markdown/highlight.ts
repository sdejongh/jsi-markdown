/**
 * Syntax highlighting with highlight.js, loaded lazily: the core plus a small
 * common set are registered up front, every other language is imported on demand.
 * Auto-detection is never used.
 */
import hljs from "highlight.js/lib/core";
import { sanitizeHtml } from "./sanitize";
import bash from "highlight.js/lib/languages/bash";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import python from "highlight.js/lib/languages/python";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

hljs.registerLanguage("bash", bash);
hljs.registerLanguage("css", css);
hljs.registerLanguage("diff", diff);
hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("json", json);
hljs.registerLanguage("markdown", markdown);
hljs.registerLanguage("python", python);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("yaml", yaml);

/** Lazy loaders for a curated set of other highlight.js languages (the long tail of 190 esoteric ones is left out to keep the bundle small). */
const loaders = import.meta.glob<{ default: Parameters<typeof hljs.registerLanguage>[1] }>(
  "/node_modules/highlight.js/lib/languages/{abnf,accesslog,actionscript,ada,apache,applescript,armasm,asciidoc,autohotkey,autoit,awk,basic,bnf,brainfuck,c,clojure,cmake,coffeescript,cos,cpp,crystal,csharp,csp,d,dart,diff,django,dns,dockerfile,dos,dts,dust,ebnf,elixir,elm,erb,erlang,excel,fix,flix,fortran,fsharp,gams,gauss,gcode,gherkin,glsl,go,golo,gradle,graphql,groovy,handlebars,haskell,haxe,http,ini,isbl,java,jboss-cli,json,julia,kotlin,lasso,latex,ldif,less,lisp,livescript,llvm,lsl,lua,makefile,mathematica,matlab,mel,mipsasm,monkey,moonscript,n1ql,nginx,nim,nix,objectivec,ocaml,openscad,oxygene,parser3,perl,pf,pgsql,php,plaintext,pony,powershell,processing,profile,prolog,properties,protobuf,puppet,purebasic,q,qml,r,reasonml,roboconf,routeros,rsl,ruby,ruleslanguage,rust,sas,scala,scheme,scilab,scss,shell,smalltalk,sml,sql,stan,stata,step21,stylus,subunit,swift,taggerscript,tap,tcl,thrift,tp,twig,vala,vbnet,vbscript,verilog,vhdl,vim,wasm,x86asm,xl,xquery,yaml}.js",
);
const loaderByName = new Map<string, () => Promise<{ default: Parameters<typeof hljs.registerLanguage>[1] }>>();
for (const [path, loader] of Object.entries(loaders)) {
  const name = /\/([^/]+)\.js$/.exec(path)?.[1];
  if (name) loaderByName.set(name, loader);
}

/** Common fence names that are not highlight.js language names or aliases of an already registered language. */
const ALIASES: Record<string, string> = {
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript", node: "javascript",
  ts: "typescript", tsx: "typescript", sh: "bash", shell: "bash", zsh: "bash", console: "bash", py: "python",
  yml: "yaml", html: "xml", htm: "xml", xhtml: "xml", svg: "xml", vue: "xml", svelte: "xml", rss: "xml",
  rs: "rust", golang: "go", rb: "ruby", kt: "kotlin", cs: "csharp", "c#": "csharp", "c++": "cpp", cc: "cpp",
  h: "c", hpp: "cpp", objc: "objectivec", ps1: "powershell", pwsh: "powershell", docker: "dockerfile",
  tex: "latex", jsonc: "json", json5: "json", patch: "diff", md: "markdown", mkd: "markdown", toml: "ini",
  gql: "graphql", pgsql: "pgsql", postgres: "pgsql", postgresql: "pgsql", mysql: "sql", hs: "haskell",
  ex: "elixir", exs: "elixir", erl: "erlang", jl: "julia", pl: "perl", kts: "kotlin", "f#": "fsharp",
  vb: "vbnet", asm: "x86asm", bat: "dos", cmd: "dos", make: "makefile", mk: "makefile", proto: "protobuf",
  tf: "hcl", terraform: "hcl", nginxconf: "nginx", conf: "ini", cfg: "ini", txt: "plaintext", text: "plaintext",
};

const pending = new Map<string, Promise<boolean>>();

/** Canonical highlight.js name for a fence language, or null when there is none. */
function resolveName(lang: string): string | null {
  const key = lang.toLowerCase();
  if (hljs.getLanguage(key)) return key;
  const aliased = ALIASES[key] ?? key;
  if (aliased === "plaintext") return null;
  if (hljs.getLanguage(aliased)) return aliased;
  return loaderByName.has(aliased) ? aliased : null;
}

/** Make sure the languages used by a document are registered. Never rejects. */
export async function ensureLanguages(langs: Iterable<string>): Promise<void> {
  const jobs: Promise<boolean>[] = [];
  for (const lang of langs) {
    const name = resolveName(lang);
    if (!name || hljs.getLanguage(name)) continue;
    let job = pending.get(name);
    if (!job) {
      job = loaderByName
        .get(name)!()
        .then((module) => {
          hljs.registerLanguage(name, module.default);
          return true;
        })
        .catch(() => false)
        .finally(() => pending.delete(name));
      pending.set(name, job);
    }
    jobs.push(job);
  }
  if (jobs.length) await Promise.all(jobs);
}

const MAX_HIGHLIGHT_LENGTH = 200_000;
const cache = new Map<string, string>();

/** Highlighted HTML of `code`, or null when the language is unknown / not loaded yet (caller escapes). */
export function highlightCode(code: string, lang: string): string | null {
  const name = resolveName(lang);
  if (!name || !hljs.getLanguage(name) || code.length > MAX_HIGHLIGHT_LENGTH) return null;
  const key = `${name}\u0000${code}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let html: string;
  try {
    // Sanitised once, when it enters the cache.
    html = sanitizeHtml(hljs.highlight(code, { language: name, ignoreIllegals: true }).value);
  } catch {
    return null;
  }
  if (cache.size > 300) cache.delete(cache.keys().next().value as string);
  cache.set(key, html);
  return html;
}
