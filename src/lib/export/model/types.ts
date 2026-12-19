/**
 * Intermediate document model shared by the office exporters (DOCX, ODT).
 *
 * The rendered Markdown DOM is converted once into this small typed tree
 * (`build.ts`), external resources are resolved in one async pass
 * (`resources.ts`), then each writer serialises the tree synchronously.
 */

/** Character formatting of a text run. */
export interface Marks {
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  underline?: boolean;
  code?: boolean;
  mark?: boolean;
  sub?: boolean;
  sup?: boolean;
  kbd?: boolean;
  /** Text colour as `RRGGBB` (syntax highlighting). */
  color?: string;
}

/** A light, DOM-free copy of a MathML tree (element names without namespace prefix). */
export interface MathNode {
  tag: string;
  attrs: Record<string, string>;
  children: MathNode[];
  /** Text content of token elements (mi, mn, mo, mtext, ms). */
  text?: string;
}

export interface MathData {
  tex: string;
  /** The `<math>` element content (children of `semantics` minus annotations), or null when KaTeX failed. */
  mathml: MathNode | null;
  display: boolean;
}

/** An image after resource resolution: PNG, JPEG or GIF bytes ready to embed. */
export interface ResolvedImage {
  bytes: Uint8Array;
  mime: "image/png" | "image/jpeg" | "image/gif";
  /** Intrinsic size in CSS pixels (always > 0). */
  width: number;
  height: number;
}

export type Inline =
  | { type: "text"; text: string; marks: Marks }
  | { type: "break" }
  | { type: "tab" }
  | { type: "link"; href: string; children: Inline[] }
  | { type: "image"; src: string; alt: string; title: string; resolved?: ResolvedImage | null }
  | { type: "math"; math: MathData }
  | { type: "footnote"; blocks: Block[] }
  | { type: "checkbox"; checked: boolean };

export interface ListItem {
  /** Task list state, or null for a regular item. */
  checked: boolean | null;
  blocks: Block[];
}

export type CalloutKind = "note" | "tip" | "important" | "warning" | "caution";

export type Alignment = "left" | "center" | "right" | null;

export interface TableCell {
  inlines: Inline[];
  align: Alignment;
  header: boolean;
}

export interface TocEntry {
  level: number;
  text: string;
  id: string;
}

export type Block =
  | { type: "heading"; level: number; id: string; inlines: Inline[] }
  | { type: "paragraph"; inlines: Inline[]; align?: Alignment }
  | { type: "list"; ordered: boolean; start: number; items: ListItem[] }
  | { type: "deflist"; items: { term: Inline[]; definitions: Block[][] }[] }
  | { type: "quote"; blocks: Block[] }
  | { type: "callout"; kind: CalloutKind; title: Inline[]; blocks: Block[] }
  | { type: "code"; lang: string; lines: Inline[][] }
  | { type: "table"; rows: TableCell[][]; headerRows: number; columns: Alignment[] }
  | { type: "math"; math: MathData }
  | {
      type: "diagram";
      source: string;
      /** SVG markup to rasterise (set by the resource pass), or null. */
      svg: string | null;
      resolved?: ResolvedImage | null;
    }
  | { type: "hr" }
  | { type: "toc"; entries: TocEntry[] };

export interface DocumentMeta {
  title: string;
  author: string | null;
  date: string | null;
  lang: string;
  /** Show a title block (front matter has a title). */
  titleBlock: boolean;
  /** Front matter subtitle / description, when present. */
  subtitle: string | null;
  created: Date;
}

export interface PageSetup {
  /** Page size in millimetres (orientation applied). */
  widthMm: number;
  heightMm: number;
  landscape: boolean;
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
}

export interface OfficeDocument {
  meta: DocumentMeta;
  page: PageSetup;
  blocks: Block[];
}
