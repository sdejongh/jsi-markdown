/** Open modal panels, innermost last (so only the topmost one handles fallback keys). */
const stack: HTMLElement[] = [];

export const modalStack = {
  push(panel: HTMLElement): () => void {
    stack.push(panel);
    return () => {
      const index = stack.lastIndexOf(panel);
      if (index >= 0) stack.splice(index, 1);
    };
  },
  top(): HTMLElement | null {
    return stack[stack.length - 1] ?? null;
  },
};
