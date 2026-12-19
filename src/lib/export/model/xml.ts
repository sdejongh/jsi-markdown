/**
 * XML string building. Every piece of document text goes through `esc()`/`attr()`:
 * markup is escaped and characters that are illegal in XML 1.0 (C0 controls
 * other than tab/LF/CR, lone surrogates, U+FFFE/U+FFFF) are removed.
 */

// Surrogate pairs are matched first so that they can be kept; any other match is illegal
// (C0 controls other than tab/LF/CR, lone surrogates, U+FFFE/U+FFFF). No lookbehind:
// older WebKit cannot parse it.
// eslint-disable-next-line no-control-regex
const ILLEGAL = /[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/g;

/** Remove characters that cannot appear in an XML 1.0 document. */
export function cleanXmlText(text: string): string {
  return text.replace(ILLEGAL, (match) => (match.length === 2 ? match : ""));
}

const TEXT_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
const ATTR_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "\t": "&#9;",
  "\n": "&#10;",
  "\r": "&#13;",
};

/** Escape character data. */
export function esc(text: string): string {
  return cleanXmlText(text).replace(/[&<>]/g, (c) => TEXT_ESCAPES[c]);
}

/** Escape an attribute value (double-quoted). */
export function attr(value: string | number): string {
  return cleanXmlText(String(value)).replace(/[&<>"\t\n\r]/g, (c) => ATTR_ESCAPES[c]);
}

/** `name="value"` pairs; undefined/null/false values are skipped. */
export function attrs(map: Record<string, string | number | boolean | null | undefined>): string {
  let out = "";
  for (const [name, value] of Object.entries(map)) {
    if (value === undefined || value === null || value === false) continue;
    out += ` ${name}="${attr(value === true ? "true" : value)}"`;
  }
  return out;
}

/** An element: self-closing when `content` is empty. */
export function el(name: string, attributes: Record<string, string | number | boolean | null | undefined> = {}, content = ""): string {
  const a = attrs(attributes);
  return content === "" ? `<${name}${a}/>` : `<${name}${a}>${content}</${name}>`;
}

export const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const encoder = new TextEncoder();
export function utf8(text: string): Uint8Array {
  return encoder.encode(text);
}
