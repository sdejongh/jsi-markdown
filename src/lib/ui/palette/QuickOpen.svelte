<script lang="ts">
  import { documents } from "../../core/documents.svelte";
  import { basename, dirname, isMarkdownPath } from "../../core/paths";
  import { settings } from "../../core/settings.svelte";
  import { uiState } from "../../core/ui-state.svelte";
  import { workspace } from "../../core/workspace.svelte";
  import { t } from "../../i18n/index.svelte";
  import { rankItems } from "../fuzzy";
  import { File, FileText } from "../icons";
  import Picker, { type PickerItem } from "./Picker.svelte";
  import { listWorkspaceFiles } from "./workspace-files";

  const LIMIT = 100;

  interface Entry {
    key: string;
    /** Document id for open untitled documents. */
    docId?: string;
    path: string | null;
    name: string;
    /** Path shown after the name (relative to the folder when possible). */
    location: string;
    source: "open" | "recent" | "folder";
  }

  let query = $state("");
  let folderFiles = $state.raw<string[]>([]);
  let loading = $state(false);

  const root = workspace.folder;
  if (root) {
    loading = true;
    listWorkspaceFiles(root)
      .then((files) => (folderFiles = files))
      .catch(() => (folderFiles = []))
      .finally(() => (loading = false));
  }

  function location(path: string): string {
    const dir = dirname(path);
    if (root && (dir === root || dir.startsWith(root + "/") || dir.startsWith(root + "\\"))) {
      return dir.slice(root.length).replace(/^[\\/]/, "") || "";
    }
    return dir;
  }

  const entries = $derived.by((): Entry[] => {
    const seen = new Set<string>();
    const list: Entry[] = [];
    const add = (entry: Entry) => {
      if (seen.has(entry.key)) return;
      seen.add(entry.key);
      list.push(entry);
    };
    for (const doc of documents.list) {
      add({
        key: doc.path ?? doc.id,
        docId: doc.id,
        path: doc.path,
        name: doc.name,
        location: doc.path ? location(doc.path) : "",
        source: "open",
      });
    }
    for (const path of settings.value.workspace.recentFiles) {
      add({ key: path, path, name: basename(path), location: location(path), source: "recent" });
    }
    for (const path of folderFiles) {
      add({ key: path, path, name: basename(path), location: location(path), source: "folder" });
    }
    return list;
  });

  const groupLabel = (source: Entry["source"]) =>
    source === "open" ? t("ui.quickOpen.open") : source === "recent" ? t("ui.quickOpen.recent") : t("ui.quickOpen.folder");

  function toItem(entry: Entry, positions?: readonly number[], group?: string): PickerItem {
    return {
      key: entry.key,
      label: entry.name,
      positions,
      description: entry.location,
      icon: !entry.path || isMarkdownPath(entry.path) ? FileText : File,
      group,
    };
  }

  const items = $derived.by((): PickerItem[] => {
    const text = query.trim();
    if (!text) {
      // Open and recent documents first, then Markdown files of the folder.
      const shown = entries.filter((entry) => entry.source !== "folder" || (entry.path && isMarkdownPath(entry.path)));
      let previous: Entry["source"] | null = null;
      return shown.slice(0, LIMIT).map((entry) => {
        const group = entry.source !== previous ? groupLabel(entry.source) : undefined;
        previous = entry.source;
        return toItem(entry, undefined, group);
      });
    }
    const boost = (entry: Entry) =>
      (entry.source === "open" ? 25 : entry.source === "recent" ? 15 : 0) + (entry.path && isMarkdownPath(entry.path) ? 10 : 0);
    // Match on the file name first; fall back to the relative path.
    const byName = rankItems(entries, text, (entry) => entry.name, boost, LIMIT);
    const matched = new Set(byName.map((result) => result.item.key));
    const byPath = text.length > 1
      ? rankItems(
          entries.filter((entry) => !matched.has(entry.key)),
          text,
          (entry) => `${entry.location}/${entry.name}`,
          boost,
          LIMIT - byName.length,
        )
      : [];
    return [
      ...byName.map(({ item, match }) => toItem(item, match.positions)),
      ...byPath.map(({ item }) => toItem(item)),
    ];
  });

  $effect(() => {
    // Typing ">" switches to the command palette, like most editors.
    if (query.startsWith(">")) uiState.openModal("commandPalette", query.slice(1));
  });

  function pick(item: PickerItem) {
    const entry = entries.find((e) => e.key === item.key);
    uiState.closeModal();
    if (!entry) return;
    if (entry.docId) documents.setActive(entry.docId);
    else if (entry.path) void documents.open(entry.path);
  }
</script>

<Picker
  label={t("ui.quickOpen.label")}
  placeholder={root ? t("ui.quickOpen.placeholder") : t("ui.quickOpen.placeholderNoFolder")}
  bind:query
  {items}
  emptyText={loading ? t("ui.quickOpen.loading") : t("ui.quickOpen.empty")}
  footer={t("ui.quickOpen.footer")}
  onpick={pick}
  onclose={() => uiState.closeModal()}
/>
