<script lang="ts">
  import type { Snippet } from "svelte";
  import { onMount } from "svelte";
  import { editorBridge } from "../../core/editor-bridge";
  import { focusableIn } from "./focus";
  import { modalStack } from "./modal-stack";

  /**
   * Modal surface: backdrop, focus trap, Escape to close, focus restoration.
   * `layer="dialog"` stacks above regular modals (used by ask/prompt dialogs).
   */
  interface Props {
    /** Accessible name when there is no visible title element. */
    label?: string;
    labelledby?: string;
    describedby?: string;
    size?: "sm" | "md" | "lg" | "xl";
    /** `top` = command-palette like placement. */
    placement?: "center" | "top";
    layer?: "modal" | "dialog";
    role?: "dialog" | "alertdialog";
    onclose: () => void;
    children: Snippet;
  }

  let {
    label,
    labelledby,
    describedby,
    size = "md",
    placement = "center",
    layer = "modal",
    role = "dialog",
    onclose,
    children,
  }: Props = $props();

  let panel: HTMLDivElement;
  let pressedOnBackdrop = false;

  onMount(() => {
    const unregister = modalStack.push(panel);
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const initial =
      panel.querySelector<HTMLElement>("[data-autofocus]") ?? focusableIn(panel)[0] ?? panel;
    initial.focus();
    return () => {
      unregister();
      // Restore focus to where it was, or give it back to the editor.
      queueMicrotask(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        if (previous?.isConnected) previous.focus();
        else editorBridge()?.focus();
      });
    };
  });

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      event.stopPropagation();
      onclose();
      return;
    }
    if (event.key !== "Tab") return;
    const items = focusableIn(panel);
    if (!items.length) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !panel.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }
</script>

<svelte:window
  onkeydown={(event) => {
    // Focus fell out of the dialog (the focused element was removed): keep the keyboard in the topmost modal.
    if (!panel || modalStack.top() !== panel || panel.contains(document.activeElement)) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    panel.focus();
    onkeydown(event);
  }}
/>

<div
  class="backdrop {placement} {layer}"
  role="presentation"
  onpointerdown={(event) => (pressedOnBackdrop = event.target === event.currentTarget)}
  onclick={(event) => {
    if (pressedOnBackdrop && event.target === event.currentTarget) onclose();
    pressedOnBackdrop = false;
  }}
>
  <div
    bind:this={panel}
    class="panel {size}"
    {role}
    aria-modal="true"
    aria-label={label}
    aria-labelledby={labelledby}
    aria-describedby={describedby}
    tabindex="-1"
    {onkeydown}
  >
    {@render children()}
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal);
    display: flex;
    justify-content: center;
    align-items: center;
    padding: var(--space-6);
    background: var(--color-overlay);
    animation: fade var(--duration-normal) var(--ease-out);
  }
  .backdrop.dialog {
    z-index: var(--z-dialog);
  }
  .backdrop.top {
    align-items: flex-start;
    padding-top: min(12vh, 7rem);
    background: color-mix(in srgb, var(--color-overlay) 55%, transparent);
  }
  .panel {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-height: 100%;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-xl);
    background: var(--color-bg-elevated);
    box-shadow: var(--shadow-lg);
    animation: pop var(--duration-normal) var(--ease-out);
  }
  .panel:focus-visible {
    outline: none;
  }
  .sm {
    max-width: 26rem;
  }
  .md {
    max-width: 36rem;
  }
  .lg {
    max-width: 46rem;
  }
  .xl {
    max-width: 60rem;
    height: min(44rem, 100%);
  }
  .top .panel {
    max-height: min(32rem, 100%);
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  @keyframes pop {
    from {
      opacity: 0;
      transform: translateY(4px) scale(0.985);
    }
  }
</style>
