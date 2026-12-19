/** Test helper: run `fn` in a Svelte effect (test files are not compiled as client runes modules). */
export function watch(fn: () => void): () => void {
  return $effect.root(() => {
    $effect(fn);
  });
}
