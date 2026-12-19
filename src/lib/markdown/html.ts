const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/**
 * Placeholder (kept by the sanitiser) that `restoreTrusted()` replaces with `html` once sanitisation is done.
 * Each render has its own random nonce, so a document cannot forge a placeholder.
 */
export function trust(env: unknown, html: string): string {
  const e = env as { trusted: string[]; trustNonce: string };
  return `<i data-jsi-trust="${e.trustNonce}-${e.trusted.push(html) - 1}"></i>`;
}

/** Substitute the `trust()` placeholders in sanitised HTML; any other placeholder vanishes. */
export function restoreTrusted(html: string, table: string[], nonce: string): string {
  const prefix = `${nonce}-`;
  return html.replace(/<i data-jsi-trust="([^"]*)"><\/i>/g, (_m, id: string) =>
    id.startsWith(prefix) ? (table[Number(id.slice(prefix.length))] ?? "") : "",
  );
}
