/**
 * Context menu on an image or a link in the document: open the link, copy the file
 * it points to next to the document, remove it.
 */
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { ChangeSpec, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { ask, notify, openContextMenu, type ContextMenuEntry } from "../core/dialogs";
import { documents } from "../core/documents.svelte";
import {
  copyLinkTargetNextTo,
  isImagePath,
  isInsideDir,
  resolveLinkTarget,
  sanitizeImageFolder,
  type LinkTarget,
} from "../core/image-import";
import { basename, dirname, joinPath } from "../core/paths";
import { settings } from "../core/settings.svelte";
import { workspace } from "../core/workspace.svelte";
import { t } from "../i18n/index.svelte";
import { platform } from "../platform";
import { hrefForFile, relativePath } from "./links";

/** An inline image `![alt](url)` or link `[text](url)` found in the document. */
export interface LinkAt {
  kind: "image" | "link";
  from: number;
  to: number;
  /** Destination as written, without the optional `<...>` around it. */
  href: string;
  urlFrom: number;
  urlTo: number;
  /** Range of the alternative text (image) or of the link text. */
  textFrom: number;
  textTo: number;
}

/** The inline image or link around `pos`, innermost first. Reference-style links are ignored. */
export function linkAt(state: EditorState, pos: number): LinkAt | null {
  // The parser works lazily: make sure it has reached the position.
  const tree = ensureSyntaxTree(state, Math.min(pos + 1, state.doc.length), 100) ?? syntaxTree(state);
  for (const side of [1, -1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(pos, side); node; node = node.parent) {
      if (node.name !== "Image" && node.name !== "Link") continue;
      const url = node.getChild("URL");
      const marks = node.getChildren("LinkMark");
      if (!url || marks.length < 2) return null;
      let urlFrom = url.from;
      let urlTo = url.to;
      if (state.sliceDoc(urlFrom, urlFrom + 1) === "<" && state.sliceDoc(urlTo - 1, urlTo) === ">") {
        urlFrom++;
        urlTo--;
      }
      return {
        kind: node.name === "Image" ? "image" : "link",
        from: node.from,
        to: node.to,
        href: state.sliceDoc(urlFrom, urlTo),
        urlFrom,
        urlTo,
        textFrom: marks[0].to,
        textTo: marks[1].from,
      };
    }
  }
  return null;
}

/**
 * The edit that removes `link`: a link keeps its text, an image goes away, and takes
 * its line with it when it was alone on it.
 */
export function removalChange(state: EditorState, link: LinkAt): ChangeSpec {
  if (link.kind === "link") return { from: link.from, to: link.to, insert: state.sliceDoc(link.textFrom, link.textTo) };
  const line = state.doc.lineAt(link.from);
  const alone = link.to <= line.to && (state.sliceDoc(line.from, link.from) + state.sliceDoc(link.to, line.to)).trim() === "";
  if (!alone) return { from: link.from, to: link.to };
  if (line.to === state.doc.length) return { from: Math.max(line.from - 1, 0), to: line.to };
  // Between two blank lines, one of them goes too: no double gap is left behind.
  const blank = (n: number) => state.doc.line(n).text.trim() === "";
  const next = line.number + 1;
  const gap = (line.number === 1 || blank(line.number - 1)) && blank(next) && state.doc.line(next).to < state.doc.length;
  return { from: line.from, to: gap ? state.doc.line(next).to + 1 : line.to + 1 };
}

/**
 * Can the file behind this link be copied next to the document? Only image files are:
 * a document is untrusted, and `![logo](../.ssh/id_rsa)` must not get a private file
 * copied into a folder that may be shared.
 */
export function canCopyLocally(link: LinkAt, target: LinkTarget | null): target is LinkTarget {
  if (!target) return false;
  if (target.kind === "remote") return link.kind === "image";
  return !target.inside && isImagePath(target.path);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function copyLocally(view: EditorView, link: LinkAt, target: LinkTarget): Promise<void> {
  const doc = documents.active;
  if (!doc?.path) return;
  const folder = sanitizeImageFolder(settings.value.editor.imageFolder);
  let copy: string;
  try {
    copy = await copyLinkTargetNextTo(doc.path, target, folder);
  } catch (error) {
    notify("error", t("editor.linkMenu.copyFailed"), errorMessage(error));
    return;
  }
  if (documents.active?.id !== doc.id) return;
  // The document may have changed while a download was running: find the destination again.
  let { urlFrom, urlTo } = link;
  if (view.state.sliceDoc(urlFrom, urlTo) !== link.href) {
    const index = view.state.doc.toString().indexOf(`](${link.href}`);
    const moved = index < 0 ? null : linkAt(view.state, index + 2);
    if (!moved || moved.href !== link.href) {
      notify("warning", t("editor.linkMenu.moved", { path: relativePath(dirname(doc.path), copy) }));
      return;
    }
    ({ urlFrom, urlTo } = moved);
  }
  view.dispatch({ changes: { from: urlFrom, to: urlTo, insert: hrefForFile(copy, doc.path) }, userEvent: "input.replace" });
  notify("success", t("editor.linkMenu.copied", { path: relativePath(dirname(doc.path), copy) }));
}

async function remove(view: EditorView, link: LinkAt, target: LinkTarget | null): Promise<void> {
  const doc = documents.active;
  view.dispatch({ changes: removalChange(view.state, link), userEvent: "delete" });
  view.focus();
  // Offer to delete the file too when it is a copy kept in the image folder that this
  // document no longer uses. Other documents may still use it: always ask.
  if (link.kind !== "image" || target?.kind !== "local" || !doc?.path) return;
  const imageDir = joinPath(dirname(doc.path), sanitizeImageFolder(settings.value.editor.imageFolder));
  if (!isInsideDir(imageDir, target.path) || view.state.doc.toString().includes(link.href)) return;
  if (!(await platform().stat(target.path).catch(() => null))?.isFile) return;
  const answer = await ask({
    title: t("editor.linkMenu.trash.title"),
    message: t("editor.linkMenu.trash.message", { name: basename(target.path) }),
    detail: t("editor.linkMenu.trash.detail"),
    buttons: [
      { id: "trash", label: t("editor.linkMenu.trash.confirm"), kind: "danger" },
      { id: "keep", label: t("editor.linkMenu.trash.keep") },
    ],
    cancelId: "keep",
  });
  if (answer !== "trash") return;
  try {
    await platform().remove(target.path);
    if (workspace.root) void workspace.refresh(imageDir);
  } catch (error) {
    notify("error", t("editor.linkMenu.trash.failed", { name: basename(target.path) }), errorMessage(error));
  }
}

/**
 * The image whose preview is shown below the line ending at `pos` (live mode shows one
 * while the source of an image is being edited): the image the caret is in, else the
 * last one of the line.
 */
export function imageOnLine(state: EditorState, pos: number): LinkAt | null {
  const line = state.doc.lineAt(pos);
  const tree = ensureSyntaxTree(state, line.to, 100) ?? syntaxTree(state);
  const images: LinkAt[] = [];
  tree.iterate({
    from: line.from,
    to: line.to,
    enter(node) {
      if (node.name !== "Image") return;
      const image = linkAt(state, node.from + 1);
      if (image?.kind === "image" && image.from === node.from) images.push(image);
    },
  });
  const head = state.selection.main.head;
  return images.find((image) => image.from <= head && head <= image.to) ?? images.at(-1) ?? null;
}

/** Position under the pointer, including inside a rendered live-mode widget. */
function positionAt(view: EditorView, event: MouseEvent): number | null {
  const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
  if (pos !== null) return pos;
  const target = event.target;
  if (!(target instanceof Node) || !view.contentDOM.contains(target) || target === view.contentDOM) return null;
  try {
    return view.posAtDOM(target);
  } catch {
    return null;
  }
}

/** Right click on an image or a link: show its menu instead of the default one. */
export function linkContextMenu(openLink: (href: string) => void) {
  return EditorView.domEventHandlers({
    contextmenu(event, view) {
      const element = event.target instanceof Element ? event.target : null;
      const picture = element?.closest(".cm-lp-image") ?? null;
      // On text, a selection keeps the default menu (copy, cut...). A picture always gets its own.
      if (!picture && !view.state.selection.main.empty) return false;
      let link: LinkAt | null;
      if (picture?.classList.contains("cm-lp-image-block") && view.contentDOM.contains(picture)) {
        // Preview shown below the line while the source of the image is being edited.
        link = imageOnLine(view.state, view.posAtDOM(picture));
      } else {
        const pos = positionAt(view, event);
        link = pos === null ? null : linkAt(view.state, pos);
      }
      if (!link) return false;

      const docPath = documents.active?.path ?? null;
      const target = resolveLinkTarget(link.href, docPath);
      const items: ContextMenuEntry[] = [];
      if (link.kind === "link") items.push({ label: t("editor.linkMenu.open"), run: () => openLink(link.href) });
      if (canCopyLocally(link, target)) {
        const folder = sanitizeImageFolder(settings.value.editor.imageFolder);
        items.push({
          label: t(docPath ? "editor.linkMenu.copy" : "editor.linkMenu.copyUnsaved", { folder }),
          disabled: !docPath || view.state.readOnly,
          run: () => void copyLocally(view, link, target),
        });
      }
      if (items.length > 0) items.push("separator");
      items.push({
        label: t(link.kind === "image" ? "editor.linkMenu.removeImage" : "editor.linkMenu.removeLink"),
        danger: true,
        disabled: view.state.readOnly,
        run: () => void remove(view, link, target),
      });
      if (!openContextMenu(event.clientX, event.clientY, items)) return false;
      event.preventDefault();
      return true;
    },
  });
}
