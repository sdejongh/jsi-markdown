<script lang="ts">
  import { isCommandEnabled, listCommands, type Command } from "../../core/commands.svelte";
  import { uiState } from "../../core/ui-state.svelte";
  import { t } from "../../i18n/index.svelte";
  import { rankItems } from "../fuzzy";
  import { runCommand, shortcutFor } from "../shortcuts";
  import Picker, { type PickerItem } from "./Picker.svelte";
  import { recentCommands, rememberCommand } from "./recent-commands";

  const RECENT_BOOST = 40;
  const LIMIT = 200;

  let query = $state(uiState.modalArg ?? "");
  const recent = recentCommands();
  const recentRank = new Map(recent.map((id, index) => [id, index]));

  const commands = $derived(listCommands().filter((command) => !command.hidden));
  const titled = $derived(commands.map((command) => ({ command, title: t(command.title) })));

  function toItem(command: Command, title: string, positions?: readonly number[], group?: string): PickerItem {
    return {
      key: command.id,
      label: title,
      positions,
      detail: t(`ui.category.${command.category}`),
      shortcut: shortcutFor(command.id),
      disabled: !isCommandEnabled(command.id),
      group,
    };
  }

  const items = $derived.by((): PickerItem[] => {
    const text = query.trim();
    if (!text) {
      const recentItems = titled
        .filter((entry) => recentRank.has(entry.command.id))
        .sort((a, b) => recentRank.get(a.command.id)! - recentRank.get(b.command.id)!);
      const others = titled
        .filter((entry) => !recentRank.has(entry.command.id))
        .sort((a, b) => a.title.localeCompare(b.title));
      return [
        ...recentItems.map((entry, index) => toItem(entry.command, entry.title, undefined, index === 0 ? t("ui.palette.recent") : undefined)),
        ...others.map((entry, index) =>
          toItem(entry.command, entry.title, undefined, index === 0 && recentItems.length ? t("ui.palette.all") : undefined),
        ),
      ].slice(0, LIMIT);
    }
    return rankItems(
      titled,
      text,
      (entry) => entry.title,
      (entry) => {
        const rank = recentRank.get(entry.command.id);
        return rank === undefined ? 0 : RECENT_BOOST - rank * 2;
      },
      LIMIT,
    ).map(({ item, match }) => toItem(item.command, item.title, match.positions));
  });

  function pick(item: PickerItem) {
    rememberCommand(item.key);
    uiState.closeModal();
    // Let the modal unmount and restore focus before running (editor commands need the editor focused).
    queueMicrotask(() => runCommand(item.key));
  }
</script>

<Picker
  label={t("ui.palette.label")}
  placeholder={t("ui.palette.placeholder")}
  bind:query
  {items}
  emptyText={t("ui.palette.empty")}
  footer={t("ui.palette.footer")}
  onpick={pick}
  onclose={() => uiState.closeModal()}
/>
