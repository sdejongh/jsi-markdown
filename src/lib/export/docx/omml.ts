/**
 * MathML (as produced by KaTeX) -> Office Math Markup Language.
 * Covers tokens, rows, fractions, scripts, radicals, n-ary operators with
 * limits, under/over constructs, accents, bars, braces, delimiters, matrices,
 * phantoms and boxes. Anything else throws `UnsupportedMath`: the caller then
 * falls back to the TeX source.
 */
import { esc } from "../model/xml";
import type { MathNode } from "../model/types";

export class UnsupportedMath extends Error {}

const NARY = new Set(["∑", "∏", "∐", "∫", "∬", "∭", "∮", "∯", "∰", "⋀", "⋁", "⋂", "⋃", "⨀", "⨁", "⨂", "⨄", "⨆", "⨉"]);
const INTEGRALS = new Set(["∫", "∬", "∭", "∮", "∯", "∰"]);
/** Operators that end the body of an n-ary operator. */
const NARY_STOP = new Set(["=", "<", ">", "≤", "≥", "≠", "≈", "≡", "∼", "≃", "≅", "→", "←", "⇒", "⇔", "↦", ",", ";", "+", "-", "−", "±", "∓", "∣", "|"]);
const BAR_CHARS = new Set(["‾", "¯", "_", "̅", "‐", "−", "-", "―"]);
const BRACE_CHARS = new Set(["⏞", "⏟", "⏜", "⏝", "⎴", "⎵", "︷", "︸"]);

/** Spacing accent characters (as KaTeX emits them) -> the combining marks Word uses in `m:acc`. */
const COMBINING_ACCENTS: Record<string, string> = {
  "^": "\u0302",
  "ˆ": "\u0302",
  "~": "\u0303",
  "˜": "\u0303",
  "˙": "\u0307",
  "¨": "\u0308",
  "ˉ": "\u0304",
  "¯": "\u0304",
  "´": "\u0301",
  "ˊ": "\u0301",
  "`": "\u0300",
  "ˋ": "\u0300",
  "˘": "\u0306",
  "ˇ": "\u030C",
  "˚": "\u030A",
  "→": "\u20D7",
  "⃗": "\u20D7",
};

const MAX_DEPTH = 80;

function attr(value: string): string {
  return esc(value).replace(/"/g, "&quot;");
}

function textOf(node: MathNode): string {
  if (node.text !== undefined) return node.text;
  return node.children.map(textOf).join("");
}

function isMo(node: MathNode | undefined, chars?: Set<string>): boolean {
  if (!node || node.tag !== "mo") return false;
  return chars ? chars.has((node.text ?? "").trim()) : true;
}

/** The operator character of a (possibly wrapped) node, e.g. an `mo` inside an `mrow`/`mstyle`. */
function operatorOf(node: MathNode | undefined): string | null {
  let current = node;
  while (current && (current.tag === "mrow" || current.tag === "mstyle") && current.children.length === 1) current = current.children[0];
  return current && current.tag === "mo" ? (current.text ?? "").trim() : null;
}

const VARIANTS: Record<string, { scr?: string; sty?: string }> = {
  normal: { sty: "p" },
  bold: { sty: "b" },
  italic: { sty: "i" },
  "bold-italic": { sty: "bi" },
  "double-struck": { scr: "double-struck", sty: "p" },
  fraktur: { scr: "fraktur", sty: "p" },
  "bold-fraktur": { scr: "fraktur", sty: "b" },
  script: { scr: "script", sty: "p" },
  "bold-script": { scr: "script", sty: "b" },
  "sans-serif": { scr: "sans-serif", sty: "p" },
  "bold-sans-serif": { scr: "sans-serif", sty: "b" },
  "sans-serif-italic": { scr: "sans-serif", sty: "i" },
  monospace: { scr: "monospace", sty: "p" },
};

function run(text: string, props: { scr?: string; sty?: string; nor?: boolean } = {}): string {
  if (text === "") return "";
  let rPr = "";
  if (props.nor) rPr = "<m:nor/>";
  else {
    if (props.scr) rPr += `<m:scr m:val="${props.scr}"/>`;
    if (props.sty) rPr += `<m:sty m:val="${props.sty}"/>`;
  }
  return `<m:r>${rPr ? `<m:rPr>${rPr}</m:rPr>` : ""}<m:t xml:space="preserve">${esc(text)}</m:t></m:r>`;
}

function tokenRun(node: MathNode, variantInherited?: string): string {
  const text = node.text ?? "";
  const variant = node.attrs.mathvariant ?? variantInherited;
  switch (node.tag) {
    case "mi": {
      if (variant && VARIANTS[variant]) return run(text, VARIANTS[variant]);
      // Multi-letter identifiers (function names) are upright in MathML.
      return run(text, [...text].length > 1 ? { sty: "p" } : {});
    }
    case "mn":
    case "mo":
      return run(text, variant && VARIANTS[variant] && variant !== "normal" ? VARIANTS[variant] : {});
    case "mtext":
    case "ms":
      return run(node.tag === "ms" ? `"${text}"` : text, { nor: true });
    case "mspace": {
      const width = Number.parseFloat(node.attrs.width ?? "0");
      return width >= 0.2 ? run(width >= 0.9 ? "\u2003" : "\u2009") : "";
    }
    default:
      throw new UnsupportedMath(node.tag);
  }
}

class Converter {
  private depth = 0;

  /** OMML for a node, inline (the content of an argument). */
  node(node: MathNode, variant?: string): string {
    if (++this.depth > MAX_DEPTH) throw new UnsupportedMath("too deep");
    try {
      return this.convert(node, variant);
    } finally {
      this.depth--;
    }
  }

  arg(name: string, node: MathNode | undefined, variant?: string): string {
    return `<m:${name}>${node ? this.node(node, variant) : ""}</m:${name}>`;
  }

  private convert(node: MathNode, variant?: string): string {
    switch (node.tag) {
      case "mi":
      case "mn":
      case "mo":
      case "mtext":
      case "ms":
      case "mspace":
        return tokenRun(node, variant);
      case "math":
      case "mrow":
      case "semantics":
      case "mpadded":
      case "none":
        return this.row(node.children, variant);
      case "mstyle":
        return this.row(node.children, node.attrs.mathvariant ?? variant);
      case "mphantom":
        return `<m:phant><m:phantPr><m:show m:val="0"/></m:phantPr>${this.wrapE(node.children, variant)}</m:phant>`;
      case "menclose":
        return `<m:borderBox>${this.wrapE(node.children, variant)}</m:borderBox>`;
      case "mfrac": {
        this.expect(node, 2);
        const noBar = /^0(?:\.0*)?(?:px|em|pt)?$/.test((node.attrs.linethickness ?? "").trim());
        return `<m:f>${noBar ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : ""}${this.arg("num", node.children[0], variant)}${this.arg("den", node.children[1], variant)}</m:f>`;
      }
      case "msqrt":
        return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/>${this.wrapE(node.children, variant)}</m:rad>`;
      case "mroot":
        this.expect(node, 2);
        return `<m:rad>${this.arg("deg", node.children[1], variant)}${this.arg("e", node.children[0], variant)}</m:rad>`;
      case "msup":
      case "msub":
      case "msubsup":
        return this.scripts(node, [], variant).xml;
      case "munder":
      case "mover":
      case "munderover":
        return this.underOver(node, [], variant).xml;
      case "mtable":
        return this.table(node, variant);
      case "mfenced": {
        const open = node.attrs.open ?? "(";
        const close = node.attrs.close ?? ")";
        return this.delimited(open, close, node.children.map((c) => this.node(c, variant)));
      }
      default:
        throw new UnsupportedMath(node.tag);
    }
  }

  private expect(node: MathNode, count: number): void {
    if (node.children.length < count) throw new UnsupportedMath(`${node.tag} arity`);
  }

  private wrapE(children: MathNode[], variant?: string): string {
    return `<m:e>${this.row(children, variant)}</m:e>`;
  }

  private delimited(open: string, close: string, parts: string[]): string {
    const chr = (name: string, value: string) => `<m:${name} m:val="${attr(value)}"/>`;
    const elements = parts.length > 0 ? parts.map((p) => `<m:e>${p}</m:e>`).join("") : "<m:e/>";
    return `<m:d><m:dPr>${chr("begChr", open)}${chr("endChr", close)}</m:dPr>${elements}</m:d>`;
  }

  /** A sequence of siblings: handles fences (`mo fence`) and n-ary operators absorbing their body. */
  row(children: MathNode[], variant?: string): string {
    if (children.length >= 2) {
      const first = children[0];
      const last = children[children.length - 1];
      if (isMo(first) && isMo(last) && first.attrs.fence === "true" && last.attrs.fence === "true") {
        const inner = children.slice(1, -1);
        return this.delimited((first.text ?? "").trim(), (last.text ?? "").trim(), [this.row(inner, variant)]);
      }
    }
    let out = "";
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      const rest = children.slice(i + 1);
      if (child.tag === "msub" || child.tag === "msup" || child.tag === "msubsup") {
        const result = this.scripts(child, rest, variant);
        out += result.xml;
        i += result.consumed;
        continue;
      }
      if (child.tag === "munder" || child.tag === "mover" || child.tag === "munderover") {
        const result = this.underOver(child, rest, variant);
        out += result.xml;
        i += result.consumed;
        continue;
      }
      if (isMo(child, NARY)) {
        const result = this.nary((child.text ?? "").trim(), undefined, undefined, "subSup", rest, variant);
        out += result.xml;
        i += result.consumed;
        continue;
      }
      out += this.node(child, variant);
    }
    return out;
  }

  /** Body of an n-ary operator: following siblings up to a relation/separator. */
  private naryBody(rest: MathNode[], op: string, variant?: string): { xml: string; consumed: number } {
    let count = 0;
    const integral = INTEGRALS.has(op);
    while (count < rest.length) {
      const sibling = rest[count];
      const opChar = operatorOf(sibling);
      if (opChar !== null && NARY_STOP.has(opChar) && !(integral && (opChar === "+" || opChar === "-" || opChar === "−"))) break;
      if (opChar !== null && NARY.has(opChar)) break;
      count++;
    }
    return { xml: this.row(rest.slice(0, count), variant), consumed: count };
  }

  private nary(
    op: string,
    sub: MathNode | undefined,
    sup: MathNode | undefined,
    limLoc: "undOvr" | "subSup",
    rest: MathNode[],
    variant?: string,
  ): { xml: string; consumed: number } {
    const body = this.naryBody(rest, op, variant);
    const pr =
      `<m:naryPr><m:chr m:val="${attr(op)}"/><m:limLoc m:val="${limLoc}"/>` +
      `${sub ? "" : '<m:subHide m:val="1"/>'}${sup ? "" : '<m:supHide m:val="1"/>'}</m:naryPr>`;
    return {
      xml: `<m:nary>${pr}${this.arg("sub", sub, variant)}${this.arg("sup", sup, variant)}<m:e>${body.xml}</m:e></m:nary>`,
      consumed: body.consumed,
    };
  }

  private scripts(node: MathNode, rest: MathNode[], variant?: string): { xml: string; consumed: number } {
    const [base, a, b] = node.children;
    this.expect(node, node.tag === "msubsup" ? 3 : 2);
    const op = operatorOf(base);
    if (op !== null && NARY.has(op)) {
      const sub = node.tag === "msup" ? undefined : a;
      const sup = node.tag === "msup" ? a : node.tag === "msubsup" ? b : undefined;
      return this.nary(op, sub, sup, "subSup", rest, variant);
    }
    // A limit-like construct written with scripts (e.g. `\lim\nolimits_{x}`) stays a script.
    const e = this.arg("e", base, variant);
    if (node.tag === "msup") return { xml: `<m:sSup>${e}${this.arg("sup", a, variant)}</m:sSup>`, consumed: 0 };
    if (node.tag === "msub") return { xml: `<m:sSub>${e}${this.arg("sub", a, variant)}</m:sSub>`, consumed: 0 };
    return { xml: `<m:sSubSup>${e}${this.arg("sub", a, variant)}${this.arg("sup", b, variant)}</m:sSubSup>`, consumed: 0 };
  }

  private underOver(node: MathNode, rest: MathNode[], variant?: string): { xml: string; consumed: number } {
    this.expect(node, node.tag === "munderover" ? 3 : 2);
    const [base, a, b] = node.children;
    const under = node.tag === "mover" ? undefined : a;
    const over = node.tag === "mover" ? a : node.tag === "munderover" ? b : undefined;
    const op = operatorOf(base);
    if (op !== null && NARY.has(op)) return this.nary(op, under, over, "undOvr", rest, variant);

    const accentChar = (n: MathNode | undefined) => {
      const text = operatorOf(n);
      return text !== null && [...text].length === 1 ? text : null;
    };
    if (node.tag === "mover") {
      const chr = accentChar(over);
      if (chr !== null && BAR_CHARS.has(chr)) {
        return { xml: `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>${this.arg("e", base, variant)}</m:bar>`, consumed: 0 };
      }
      if (chr !== null && BRACE_CHARS.has(chr)) {
        return {
          xml: `<m:groupChr><m:groupChrPr><m:chr m:val="${attr(chr)}"/><m:pos m:val="top"/><m:vertJc m:val="bot"/></m:groupChrPr>${this.arg("e", base, variant)}</m:groupChr>`,
          consumed: 0,
        };
      }
      if (chr !== null && (node.attrs.accent === "true" || isMo(over))) {
        const mark = COMBINING_ACCENTS[chr] ?? chr;
        return { xml: `<m:acc><m:accPr><m:chr m:val="${attr(mark)}"/></m:accPr>${this.arg("e", base, variant)}</m:acc>`, consumed: 0 };
      }
      return { xml: `<m:limUpp>${this.arg("e", base, variant)}${this.arg("lim", over, variant)}</m:limUpp>`, consumed: 0 };
    }
    if (node.tag === "munder") {
      const chr = accentChar(under);
      if (chr !== null && BAR_CHARS.has(chr)) {
        return { xml: `<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr>${this.arg("e", base, variant)}</m:bar>`, consumed: 0 };
      }
      if (chr !== null && BRACE_CHARS.has(chr)) {
        return {
          xml: `<m:groupChr><m:groupChrPr><m:chr m:val="${attr(chr)}"/><m:pos m:val="bot"/><m:vertJc m:val="top"/></m:groupChrPr>${this.arg("e", base, variant)}</m:groupChr>`,
          consumed: 0,
        };
      }
      return { xml: `<m:limLow>${this.arg("e", base, variant)}${this.arg("lim", under, variant)}</m:limLow>`, consumed: 0 };
    }
    // munderover on a non-operator base: nested lower/upper limits.
    const lower = `<m:limLow>${this.arg("e", base, variant)}${this.arg("lim", under, variant)}</m:limLow>`;
    return { xml: `<m:limUpp><m:e>${lower}</m:e>${this.arg("lim", over, variant)}</m:limUpp>`, consumed: 0 };
  }

  private table(node: MathNode, variant?: string): string {
    const rows = node.children.filter((r) => r.tag === "mtr" || r.tag === "mlabeledtr");
    if (rows.length === 0) throw new UnsupportedMath("empty mtable");
    const cells = rows.map((r) => {
      const list = r.tag === "mlabeledtr" ? r.children.slice(1) : r.children;
      return list.map((cell) => (cell.tag === "mtd" ? this.row(cell.children, variant) : this.node(cell, variant)));
    });
    const width = Math.max(1, ...cells.map((r) => r.length));
    const mPr = `<m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${width}"/><m:mcJc m:val="center"/></m:mcPr></m:mc></m:mcs></m:mPr>`;
    const body = cells
      .map((r) => {
        while (r.length < width) r.push("");
        return `<m:mr>${r.map((c) => `<m:e>${c}</m:e>`).join("")}</m:mr>`;
      })
      .join("");
    return `<m:m>${mPr}${body}</m:m>`;
  }
}

/** OMML content (the children of `m:oMath`) for a MathML tree. Throws `UnsupportedMath`. */
export function mathmlToOmml(root: MathNode): string {
  return new Converter().node(root);
}

/** Plain text of a MathML tree (alt text, tests). */
export function mathText(root: MathNode): string {
  return textOf(root);
}
