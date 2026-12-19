/**
 * Inline / line-level live preview decorations, computed for the visible
 * ranges only. `buildInlineDecorations` is a pure function of the editor state,
 * the ranges to cover and the reveal ranges, so it can be unit tested.
 */
import { EditorState, type Range } from "@codemirror/state";
import { Decoration } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { IterMode, type SyntaxNode, type Tree } from "@lezer/common";
import { enclosed, touches, touchesStrictly, type ResolvedOptions, type SelRange } from "./state";
import { fenceInfo, imageInfo } from "./blocks";
import {
  CalloutIconWidget,
  calloutKind,
  CheckboxWidget,
  CodeLabelWidget,
  ImageWidget,
  MathWidget,
  TextWidget,
} from "./widgets";

export interface InlineBuildInput {
  /** Document ranges to decorate (normally `view.visibleRanges`). */
  visible: readonly { from: number; to: number }[];
  /** Reveal ranges (`revealField`): empty = render everything. */
  ranges: readonly SelRange[];
  /** `nodeFrom` of blocks already replaced by block widgets. */
  replaced: ReadonlySet<number>;
  options: ResolvedOptions;
  /** Emoji shortcode table, once loaded. */
  emoji: Record<string, string> | null;
}

export interface InlineBuildResult {
  decorations: Range<Decoration>[];
  /** Ranges that behave as atomic units (checkbox widgets). */
  atomic: Range<Decoration>[];
  /** An `Emoji` node was seen while no emoji table is loaded. */
  wantsEmoji: boolean;
}

/* ------------------------------------------------------------------ */
/* Decoration factories (shared instances)                             */
/* ------------------------------------------------------------------ */

export const hideDeco = Decoration.replace({});
const markCache = new Map<string, Decoration>();
function markDeco(cls: string): Decoration {
  let d = markCache.get(cls);
  if (!d) markCache.set(cls, (d = Decoration.mark({ class: cls })));
  return d;
}

const INLINE_STYLES: Record<string, { cls: string; mark: string }> = {
  Emphasis: { cls: "cm-lp-em", mark: "EmphasisMark" },
  StrongEmphasis: { cls: "cm-lp-strong", mark: "EmphasisMark" },
  Strikethrough: { cls: "cm-lp-strike", mark: "StrikethroughMark" },
  Highlight: { cls: "cm-lp-highlight", mark: "HighlightMark" },
  Superscript: { cls: "cm-lp-sup", mark: "SuperscriptMark" },
  Subscript: { cls: "cm-lp-sub", mark: "SubscriptMark" },
};

const HEADING_LEVEL: Record<string, number> = {
  ATXHeading1: 1,
  ATXHeading2: 2,
  ATXHeading3: 3,
  ATXHeading4: 4,
  ATXHeading5: 5,
  ATXHeading6: 6,
  SetextHeading1: 1,
  SetextHeading2: 2,
};

/* ------------------------------------------------------------------ */
/* Link reference definitions (for shortcut links `[text]`)            */
/* ------------------------------------------------------------------ */

const referenceCache = new WeakMap<Tree, Set<string>>();

export function normalizeLabel(label: string): string {
  return label.replace(/^\[|\]$/g, "").trim().replace(/\s+/g, " ").toLowerCase();
}

function referenceLabels(state: EditorState, tree: Tree): Set<string> {
  let set = referenceCache.get(tree);
  if (set) return set;
  set = new Set();
  const out = set;
  tree.iterate({
    mode: IterMode.IgnoreMounts,
    enter(n) {
      if (n.name === "LinkReference") {
        const label = n.node.getChild("LinkLabel");
        if (label) out.add(normalizeLabel(state.doc.sliceString(label.from, label.to)));
        return false;
      }
      if (n.name === "Document" || n.name === "Blockquote" || n.name === "BulletList" || n.name === "OrderedList" || n.name === "ListItem")
        return undefined;
      return false;
    },
  });
  referenceCache.set(tree, set);
  return set;
}

/* ------------------------------------------------------------------ */
/* Builder                                                             */
/* ------------------------------------------------------------------ */

interface LineDecoSpec {
  classes: Set<string>;
  styles: string[];
}

function columns(text: string): number {
  let col = 0;
  for (const ch of text) col = ch === "\t" ? col + 4 - (col % 4) : col + 1;
  return col;
}

const calloutLineRe = /^[ \t]*>[ \t]?\[!([A-Za-z]+)\]/;
const leadRe = /^[ \t]*(?:>[ \t]?)*[ \t]*/;
const quotePrefixRe = /^(?:[ \t]*>[ \t]?)*/;

export function buildInlineDecorations(state: EditorState, input: InlineBuildInput): InlineBuildResult {
  const { visible, ranges, replaced, options, emoji } = input;
  const doc = state.doc;
  const tree = syntaxTree(state);
  const decos: Range<Decoration>[] = [];
  const atomic: Range<Decoration>[] = [];
  const lines = new Map<number, LineDecoSpec>();
  const handledListLines = new Set<number>();
  let wantsEmoji = false;

  const hide = (from: number, to: number) => {
    if (to > from) decos.push(hideDeco.range(from, to));
  };
  const mark = (from: number, to: number, cls: string) => {
    if (to > from) decos.push(markDeco(cls).range(from, to));
  };
  const lineClass = (pos: number, cls: string, style?: string) => {
    const from = doc.lineAt(pos).from;
    let spec = lines.get(from);
    if (!spec) lines.set(from, (spec = { classes: new Set(), styles: [] }));
    spec.classes.add(cls);
    if (style) spec.styles.push(style);
  };
  /** Apply `fn` to each line of `from..to` that lies inside the current visible range. */
  const eachLine = (from: number, to: number, vr: { from: number; to: number }, fn: (lineFrom: number, lineTo: number, n: number) => void) => {
    const start = Math.max(from, vr.from);
    const end = Math.min(to, vr.to);
    if (start > end) return;
    let line = doc.lineAt(start);
    for (;;) {
      fn(line.from, line.to, line.number);
      if (line.to >= end || line.number >= doc.lines) break;
      line = doc.line(line.number + 1);
    }
  };
  const isRevealed = (from: number, to: number) => touches(ranges, from, to);

  /**
   * Hanging indent for a list line: the indentation and the marker are each
   * rendered in a box whose width is a whole number of `ch`, so nested markers
   * line up with their parent's text and wrapped lines align with the content.
   */
  const listPrefix = (lineFrom: number, segments: [number, number, string][], hang: string) => {
    if (handledListLines.has(lineFrom)) return;
    handledListLines.add(lineFrom);
    for (const [from, to, width] of segments)
      if (to > from)
        decos.push(Decoration.mark({ class: "cm-lp-list-prefix", attributes: { style: `min-width: ${width}` } }).range(from, to));
    lineClass(lineFrom, "cm-lp-list-line", `--lp-hang: ${hang}`);
  };

  const orderedWidths = new Map<number, number>();
  /** Widest `marker + space` (in columns) of an ordered list. */
  const orderedWidth = (list: SyntaxNode): number => {
    let w = orderedWidths.get(list.from);
    if (w !== undefined) return w;
    w = 0;
    for (let item = list.firstChild; item; item = item.nextSibling) {
      const m = item.name === "ListItem" ? item.firstChild : null;
      if (m && m.name === "ListMark") w = Math.max(w, m.to - m.from + 1);
    }
    orderedWidths.set(list.from, w);
    return w;
  };

  const handleListMark = (node: SyntaxNode) => {
    const line = doc.lineAt(node.from);
    const item = node.parent;
    const list = item?.parent;
    const ordered = list?.name === "OrderedList";
    const bulletRevealed = !ordered && isRevealed(node.from, node.to);
    if (ordered) mark(node.from, node.to, "cm-lp-ordered-mark");
    else if (!bulletRevealed) {
      let depth = 0;
      for (let p = list?.parent; p; p = p.parent) if (p.name === "BulletList" || p.name === "OrderedList") depth++;
      mark(node.from, node.to, `cm-lp-bullet cm-lp-bullet-${depth % 3}`);
    }
    // Content start: marker + spaces (+ task marker + spaces).
    let end = node.to;
    while (end < line.to && /[ \t]/.test(doc.sliceString(end, end + 1)) && end - node.to < 4) end++;
    const start = line.from + quotePrefixRe.exec(line.text)![0].length;
    const indentCols = columns(doc.sliceString(start, node.from));
    const indentSeg: [number, number, string] = [start, node.from, `${indentCols}ch`];
    const task = item?.firstChild?.nextSibling;
    const marker = task?.name === "Task" ? task.getChild("TaskMarker") : null;
    if (marker && marker.from === end && !touchesStrictly(ranges, marker.from, marker.to)) {
      // Task item: the checkbox replaces the bullet.
      const keepMark = ordered || bulletRevealed;
      if (!keepMark) hide(node.from, marker.from);
      end = marker.to;
      while (end < line.to && /[ \t]/.test(doc.sliceString(end, end + 1))) end++;
      const markWidth = keepMark ? `calc(${columns(doc.sliceString(node.from, marker.from))}ch + 1.6em)` : "1.6em";
      listPrefix(line.from, [indentSeg, [node.from, end, markWidth]], `calc(${indentCols}ch + ${markWidth})`);
      return;
    }
    let markCols = columns(doc.sliceString(node.from, end));
    if (ordered && list) {
      // Numbers are right-aligned in a box sized for the widest marker of the list.
      markCols = Math.max(markCols, orderedWidth(list));
      decos.push(
        Decoration.mark({ class: "cm-lp-list-prefix cm-lp-ordered-prefix", attributes: { style: `min-width: ${markCols}ch` } }).range(
          node.from,
          end,
        ),
      );
      listPrefix(line.from, [indentSeg], `${indentCols + markCols}ch`);
      return;
    }
    listPrefix(line.from, [indentSeg, [node.from, end, `${markCols}ch`]], `${indentCols + markCols}ch`);
  };

  const handleListContinuation = (para: SyntaxNode, vr: { from: number; to: number }) => {
    eachLine(para.from, para.to, vr, (lineFrom, lineTo) => {
      // The marker line was handled by its ListMark; lazy continuation lines have no indentation.
      if (handledListLines.has(lineFrom) || lineFrom < doc.lineAt(para.from).from) return;
      const text = doc.sliceString(lineFrom, lineTo);
      const lead = leadRe.exec(text)![0];
      if (!lead.length || lineFrom + lead.length >= lineTo) return;
      const quote = quotePrefixRe.exec(text)![0].length;
      const indent = lead.slice(quote);
      if (!indent.length) return;
      const cols = columns(indent);
      listPrefix(lineFrom, [[lineFrom + quote, lineFrom + lead.length, `${cols}ch`]], `${cols}ch`);
    });
  };

  const handleQuoteMark = (node: SyntaxNode) => {
    const line = doc.lineAt(node.from);
    // Content start of the line: after every quote marker.
    const prefix = /^[ \t]*(?:>[ \t]?)*/.exec(doc.sliceString(line.from, line.to))![0];
    if (touches(ranges, line.from, line.from + prefix.length)) return;
    const next = doc.sliceString(node.to, node.to + 1);
    hide(node.from, next === " " || next === "\t" ? node.to + 1 : node.to);
  };

  const handleBlockquote = (node: SyntaxNode, vr: { from: number; to: number }) => {
    for (let p = node.parent; p; p = p.parent) if (p.name === "Blockquote") return; // outermost only
    const first = doc.lineAt(node.from);
    const cm = calloutLineRe.exec(first.text);
    const kind = cm ? calloutKind(cm[1]) : null;
    eachLine(node.from, node.to, vr, (lineFrom, lineTo) => {
      const text = doc.sliceString(lineFrom, lineTo);
      const depth = Math.max(1, (/^[ \t]*(?:>[ \t]?)*/.exec(text)![0].match(/>/g) ?? []).length);
      lineClass(lineFrom, kind ? `cm-lp-callout cm-lp-callout-${kind}` : "cm-lp-quote", `--lp-quote-depth: ${depth}`);
      if (lineFrom === first.from) lineClass(lineFrom, kind ? "cm-lp-callout-first" : "cm-lp-quote-first");
      if (lineTo >= doc.lineAt(node.to).to) lineClass(lineFrom, kind ? "cm-lp-callout-last" : "cm-lp-quote-last");
    });
  };

  const handleCalloutMark = (node: SyntaxNode) => {
    let quote: SyntaxNode | null = node.parent;
    while (quote && quote.name !== "Blockquote") quote = quote.parent;
    if (!quote || doc.lineAt(quote.from).number !== doc.lineAt(node.from).number) return;
    const text = doc.sliceString(node.from, node.to);
    const type = /\[!([A-Za-z]+)\]/.exec(text)![1];
    const line = doc.lineAt(node.from);
    lineClass(line.from, "cm-lp-callout-title");
    if (isRevealed(node.from, node.to)) {
      mark(node.from, node.to, "cm-lp-callout-mark");
      return;
    }
    let end = node.to;
    while (end < line.to && doc.sliceString(end, end + 1) === " ") end++;
    const hasTitle = end < line.to;
    const title = hasTitle ? null : type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
    decos.push(Decoration.replace({ widget: new CalloutIconWidget(type, title) }).range(node.from, end));
  };

  const handleFencedCode = (node: SyntaxNode, vr: { from: number; to: number }) => {
    const revealed = isRevealed(node.from, node.to);
    const marks = node.getChildren("CodeMark");
    const open = marks[0];
    const firstLine = doc.lineAt(node.from);
    const lastLine = doc.lineAt(node.to);
    const close = marks.length > 1 && doc.lineAt(marks[marks.length - 1].from).number !== firstLine.number ? marks[marks.length - 1] : null;
    eachLine(node.from, node.to, vr, (lineFrom) => {
      lineClass(lineFrom, "cm-lp-code");
      if (lineFrom === firstLine.from) lineClass(lineFrom, "cm-lp-code-first");
      if (lineFrom === lastLine.from) lineClass(lineFrom, close ? "cm-lp-code-last" : "cm-lp-code-last-open");
    });
    if (revealed || !open) return;
    if (open.from >= vr.from && open.from <= vr.to) {
      const info = fenceInfo(state, node);
      const rawInfo = node.getChild("CodeInfo");
      const label = rawInfo ? doc.sliceString(rawInfo.from, rawInfo.to).trim().split(/\s+/)[0] : "";
      lineClass(firstLine.from, "cm-lp-code-fence");
      if (info || label) decos.push(Decoration.replace({ widget: new CodeLabelWidget(label) }).range(open.from, firstLine.to));
      else hide(open.from, firstLine.to);
    }
    if (close && close.from >= vr.from && close.from <= vr.to) {
      lineClass(close.from, "cm-lp-code-fence");
      hide(close.from, doc.lineAt(close.from).to);
    }
  };

  const handleHeading = (node: SyntaxNode, level: number, vr: { from: number; to: number }) => {
    const revealed = isRevealed(node.from, node.to);
    const setext = node.name.startsWith("Setext");
    const marks = node.getChildren("HeaderMark");
    if (setext) {
      const underline = marks[marks.length - 1];
      eachLine(node.from, node.to, vr, (lineFrom, lineTo) => {
        if (underline && lineFrom <= underline.from && underline.from <= lineTo) {
          if (!revealed) {
            lineClass(lineFrom, "cm-lp-setext-underline");
            hide(underline.from, underline.to);
          } else lineClass(lineFrom, "cm-lp-setext-underline-source");
        } else lineClass(lineFrom, `cm-lp-heading cm-lp-h${level}`);
      });
      return;
    }
    lineClass(node.from, `cm-lp-heading cm-lp-h${level}`);
    if (revealed) return;
    const line = doc.lineAt(node.from);
    for (const m of marks) {
      if (m.from === node.from) {
        let end = m.to;
        while (end < line.to && doc.sliceString(end, end + 1).match(/[ \t]/)) end++;
        hide(m.from, end);
      } else {
        let start = m.from;
        while (start > node.from && doc.sliceString(start - 1, start).match(/[ \t]/)) start--;
        hide(start, m.to);
      }
    }
  };

  const handleLink = (node: SyntaxNode): boolean => {
    const marks = node.getChildren("LinkMark");
    if (marks.length < 2) return false;
    const url = node.getChild("URL");
    const label = node.getChild("LinkLabel");
    const textFrom = marks[0].to;
    const textTo = marks[1].from;
    if (!url && !label) {
      const refs = referenceLabels(state, tree);
      if (!refs.has(normalizeLabel(doc.sliceString(textFrom, textTo)))) return false;
    }
    if (textTo <= textFrom) return true;
    mark(textFrom, textTo, "cm-lp-link");
    if (!isRevealed(node.from, node.to)) {
      hide(node.from, textFrom);
      hide(textTo, node.to);
    }
    return true;
  };

  for (const vr of visible) {
    tree.iterate({
      from: vr.from,
      to: vr.to,
      mode: IterMode.IgnoreMounts,
      enter: (ref) => {
        const name = ref.name;
        const node = ref.node;
        const level = HEADING_LEVEL[name];
        if (level) {
          handleHeading(node, level, vr);
          return undefined;
        }
        const style = INLINE_STYLES[name];
        if (style) {
          const ms = node.getChildren(style.mark);
          if (ms.length >= 2 && !isRevealed(node.from, node.to)) {
            const first = ms[0];
            const last = ms[ms.length - 1];
            hide(first.from, first.to);
            hide(last.from, last.to);
            mark(first.to, last.from, style.cls);
          } else mark(node.from, node.to, style.cls);
          return undefined;
        }
        switch (name) {
          case "FrontMatter":
          case "Table":
          case "BlockMath": {
            if (replaced.has(node.from)) return false;
            const cls = name === "Table" ? "cm-lp-table-source" : name === "BlockMath" ? "cm-lp-math-source" : "cm-lp-frontmatter-source";
            eachLine(node.from, node.to, vr, (lineFrom) => lineClass(lineFrom, cls));
            return false;
          }
          case "FencedCode":
            if (replaced.has(node.from)) return false;
            handleFencedCode(node, vr);
            return undefined;
          case "CodeBlock":
            eachLine(node.from, node.to, vr, (lineFrom) => lineClass(lineFrom, "cm-lp-code cm-lp-code-indented"));
            return undefined;
          case "Blockquote":
            handleBlockquote(node, vr);
            return undefined;
          case "QuoteMark":
            handleQuoteMark(node);
            return false;
          case "CalloutMark":
            handleCalloutMark(node);
            return false;
          case "ListMark":
            handleListMark(node);
            return false;
          case "Paragraph":
            if (node.parent?.name === "ListItem") handleListContinuation(node, vr);
            return undefined;
          case "Task": {
            const marker = node.getChild("TaskMarker");
            if (marker && /x/i.test(doc.sliceString(marker.from, marker.to))) {
              let start = marker.to;
              while (start < node.to && /[ \t]/.test(doc.sliceString(start, start + 1))) start++;
              mark(start, node.to, "cm-lp-task-done");
            }
            return undefined;
          }
          case "TaskMarker": {
            if (touchesStrictly(ranges, node.from, node.to)) return false;
            const checked = /x/i.test(doc.sliceString(node.from, node.to));
            const d = Decoration.replace({ widget: new CheckboxWidget(checked) }).range(node.from, node.to);
            decos.push(d);
            atomic.push(d);
            return false;
          }
          case "HorizontalRule": {
            const line = doc.lineAt(node.from);
            if (isRevealed(line.from, line.to)) {
              lineClass(line.from, "cm-lp-hr-source");
              return false;
            }
            lineClass(line.from, "cm-lp-hr");
            hide(node.from, node.to);
            return false;
          }
          case "InlineCode": {
            const ms = node.getChildren("CodeMark");
            if (ms.length >= 2 && !isRevealed(node.from, node.to)) {
              hide(ms[0].from, ms[0].to);
              hide(ms[ms.length - 1].from, ms[ms.length - 1].to);
              mark(ms[0].to, ms[ms.length - 1].from, "cm-lp-inline-code");
            } else mark(node.from, node.to, "cm-lp-inline-code cm-lp-inline-code-source");
            return false;
          }
          case "Link":
            handleLink(node);
            return undefined;
          case "Image": {
            const info = imageInfo(state, node);
            if (!info || isRevealed(node.from, node.to)) {
              mark(node.from, node.to, "cm-lp-image-source");
              return false;
            }
            const src = options.resolveImageUrl(info.src);
            const line = doc.lineAt(node.from);
            const alone =
              leadRe.test(doc.sliceString(line.from, node.from)) &&
              /^[ \t]*(?:\\)?$/.test(doc.sliceString(node.to, line.to)) &&
              leadRe.exec(doc.sliceString(line.from, node.from))![0].length === node.from - line.from;
            decos.push(Decoration.replace({ widget: new ImageWidget(src, info.alt, !alone, enclosed(ranges, node.from, node.to)) }).range(node.from, node.to));
            return false;
          }
          case "Autolink": {
            const url = node.getChild("URL");
            if (!url) return false;
            mark(url.from, url.to, "cm-lp-link");
            if (!isRevealed(node.from, node.to)) {
              hide(node.from, url.from);
              hide(url.to, node.to);
            }
            return false;
          }
          case "URL": {
            const parent = node.parent?.name;
            if (parent === "Link" || parent === "Image" || parent === "Autolink" || parent === "LinkReference") return false;
            mark(node.from, node.to, "cm-lp-link cm-lp-bare-url");
            return false;
          }
          case "Escape":
            if (!isRevealed(node.from, node.to)) hide(node.from, node.from + 1);
            return false;
          case "InlineMath": {
            const content = node.getChild("MathContent");
            if (!options.math || !content || isRevealed(node.from, node.to)) {
              mark(node.from, node.to, "cm-lp-math-source");
              return false;
            }
            const display = content.from - node.from === 2;
            const tex = doc.sliceString(content.from, content.to);
            decos.push(Decoration.replace({ widget: new MathWidget(tex, display, enclosed(ranges, node.from, node.to)) }).range(node.from, node.to));
            return false;
          }
          case "FootnoteReference": {
            const label = node.getChild("FootnoteLabel");
            if (!label) return false;
            if (isRevealed(node.from, node.to)) {
              mark(node.from, node.to, "cm-lp-footnote-source");
              return false;
            }
            hide(node.from, label.from);
            hide(label.to, node.to);
            mark(label.from, label.to, "cm-lp-footnote-ref");
            return false;
          }
          case "FootnoteDefinitionLabel":
            mark(node.from, node.to, "cm-lp-footnote-def");
            return false;
          case "LinkReference":
            eachLine(node.from, node.to, vr, (lineFrom) => lineClass(lineFrom, "cm-lp-link-def"));
            return false;
          case "Emoji": {
            if (!emoji) {
              wantsEmoji = true;
              return false;
            }
            const code = doc.sliceString(node.from + 1, node.to - 1);
            const ch = emoji[code];
            if (ch && !isRevealed(node.from, node.to))
              decos.push(Decoration.replace({ widget: new TextWidget(ch, "cm-lp-emoji") }).range(node.from, node.to));
            return false;
          }
          case "HTMLBlock":
          case "HTMLTag":
          case "Comment":
          case "CommentBlock":
          case "ProcessingInstructionBlock":
          case "LinkLabel":
          case "LinkTitle":
          case "CodeText":
          case "CodeMark":
          case "CodeInfo":
          case "HeaderMark":
          case "MathContent":
            return false;
          default:
            return undefined;
        }
      },
    });
  }

  for (const [from, spec] of lines) {
    const attributes: Record<string, string> = { class: [...spec.classes].join(" ") };
    if (spec.styles.length) attributes.style = spec.styles.join("; ");
    decos.push(Decoration.line({ attributes }).range(from));
  }
  return { decorations: decos, atomic, wantsEmoji };
}
