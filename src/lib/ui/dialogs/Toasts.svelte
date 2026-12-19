<script lang="ts">
  import { t } from "../../i18n/index.svelte";
  import { dialogStore, type Toast } from "../dialog-store.svelte";
  import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "../icons";

  const icons = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleAlert };

  /** Auto-dismiss timers; hovering or focusing the stack pauses all of them. */
  const timers = new Map<number, { remaining: number; started: number; handle: ReturnType<typeof setTimeout> | null }>();
  let paused = false;

  function start(toast: Toast) {
    const timer = timers.get(toast.id);
    if (!timer || timer.handle || paused) return;
    timer.started = performance.now();
    timer.handle = setTimeout(() => dismiss(toast.id), timer.remaining);
  }

  function dismiss(id: number) {
    const timer = timers.get(id);
    if (timer?.handle) clearTimeout(timer.handle);
    timers.delete(id);
    dialogStore.dismiss(id);
  }

  function pause() {
    paused = true;
    for (const timer of timers.values()) {
      if (!timer.handle) continue;
      clearTimeout(timer.handle);
      timer.handle = null;
      timer.remaining = Math.max(1200, timer.remaining - (performance.now() - timer.started));
    }
  }

  function resume() {
    paused = false;
    for (const toast of dialogStore.toasts) start(toast);
  }

  $effect(() => {
    const ids = new Set(dialogStore.toasts.map((toast) => toast.id));
    for (const toast of dialogStore.toasts) {
      if (toast.timeout > 0 && !timers.has(toast.id)) {
        timers.set(toast.id, { remaining: toast.timeout, started: 0, handle: null });
        start(toast);
      }
    }
    for (const [id, timer] of timers) {
      if (!ids.has(id)) {
        if (timer.handle) clearTimeout(timer.handle);
        timers.delete(id);
      }
    }
  });

  let expanded = $state<Record<number, boolean>>({});
</script>

<section
  class="toasts"
  aria-label={t("ui.toast.region")}
  onpointerenter={pause}
  onpointerleave={resume}
  onfocusin={pause}
  onfocusout={resume}
>
  {#each dialogStore.toasts as toast (toast.id)}
    {@const Icon = icons[toast.kind]}
    <div class="toast {toast.kind}" role={toast.kind === "error" ? "alert" : "status"}>
      <Icon class="kind-icon" strokeWidth={1.75} aria-hidden="true" />
      <div class="content">
        <p class="message">{toast.message}</p>
        {#if toast.detail}
          <p class="detail" class:clamped={!expanded[toast.id]}>{toast.detail}</p>
          {#if toast.detail.length > 140}
            <button type="button" class="more" onclick={() => (expanded[toast.id] = !expanded[toast.id])}>
              {expanded[toast.id] ? t("ui.toast.less") : t("ui.toast.more")}
            </button>
          {/if}
        {/if}
        {#if toast.action}
          <button
            type="button"
            class="action"
            onclick={() => {
              toast.action?.run();
              dismiss(toast.id);
            }}
          >
            {toast.action.label}
          </button>
        {/if}
      </div>
      <button type="button" class="close" aria-label={t("ui.toast.dismiss")} onclick={() => dismiss(toast.id)}>
        <X strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  {/each}
</section>

<style>
  .toasts {
    position: fixed;
    right: var(--space-4);
    bottom: calc(var(--size-statusbar) + var(--space-3));
    z-index: var(--z-toast);
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-2);
    width: min(24rem, calc(100vw - 2rem));
    pointer-events: none;
  }
  .toast {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    width: 100%;
    padding: var(--space-3) var(--space-2) var(--space-3) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-bg-elevated);
    box-shadow: var(--shadow-md);
    pointer-events: auto;
    animation: slide var(--duration-normal) var(--ease-out);
  }
  .toast :global(.kind-icon) {
    width: 1.125rem;
    height: 1.125rem;
    flex: none;
    margin-top: 1px;
  }
  .info :global(.kind-icon) {
    color: var(--color-accent);
  }
  .success :global(.kind-icon) {
    color: var(--color-success);
  }
  .warning :global(.kind-icon) {
    color: var(--color-warning);
  }
  .error :global(.kind-icon) {
    color: var(--color-danger);
  }
  .error {
    border-color: color-mix(in srgb, var(--color-danger) 35%, var(--color-border));
  }
  .content {
    flex: 1;
    min-width: 0;
  }
  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .message {
    font-weight: 500;
    line-height: 1.4;
  }
  .detail {
    margin-top: 2px;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    white-space: pre-wrap;
  }
  .detail.clamped {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .more {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    text-decoration: underline;
  }
  .action {
    margin-top: var(--space-2);
    height: var(--size-control-sm);
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-text);
    font-size: var(--font-size-sm);
    font-weight: 500;
  }
  .action:hover {
    background: var(--color-bg-hover);
  }
  .close {
    display: grid;
    place-items: center;
    flex: none;
    width: 1.5rem;
    height: 1.5rem;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text-faint);
  }
  .close:hover {
    background: var(--color-bg-hover);
    color: var(--color-text);
  }
  .close :global(svg) {
    width: 0.875rem;
    height: 0.875rem;
  }
  @keyframes slide {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }
</style>
