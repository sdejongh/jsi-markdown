// Prints a deterministic Markdown document of about N lines to stdout.
// Usage: node tests/fixtures/generate-long.mjs [lines=10000]

const DEFAULT_LINES = 10000;

const requested = process.argv[2] === undefined ? DEFAULT_LINES : Number(process.argv[2]);
if (!Number.isInteger(requested) || requested <= 0) {
  console.error(`Invalid line count: ${process.argv[2]}`);
  process.exit(1);
}

// Each block type is produced in a fixed rotation so the output is varied but reproducible.
function block(k) {
  const n = k + 1;
  switch (k % 6) {
    case 0:
      return [
        `## Section ${n}`,
        '',
        `Paragraph ${n} explains the topic with **bold** words, *italic* words and a [reference](https://example.com/section/${n}).`,
        '',
      ];
    case 1:
      return [
        `- Item ${n}.a with some text`,
        `  - Nested item ${n}.a.1`,
        `  - Nested item ${n}.a.2`,
        `- Item ${n}.b with \`inline code\``,
        '',
        `1. Ordered step ${n}.1`,
        `2. Ordered step ${n}.2`,
        '',
      ];
    case 2:
      return [
        '| Key | Value | Unit |',
        '|:----|:-----:|-----:|',
        `| row-${n}-a | ${n * 3} | ms |`,
        `| row-${n}-b | ${n * 7} | kB |`,
        `| row-${n}-c | ${n * 11} | items |`,
        '',
      ];
    case 3:
      return [
        '```javascript',
        `function compute${n}(x) {`,
        `  return x * ${n} + ${n % 7};`,
        '}',
        '```',
        '',
      ];
    case 4:
      return [
        `Inline math for step ${n}: $x_{${n}} = ${n} \\cdot \\alpha$ and $\\sum_{i=1}^{${n}} i = \\frac{${n}(${n}+1)}{2}$.`,
        '',
      ];
    default:
      return [
        '$$',
        `\\int_0^{${n}} t^2 \\, dt = \\frac{${n}^3}{3}`,
        '$$',
        '',
        `> Callout-style note for block ${n}, written as plain quoted text.`,
        '',
      ];
  }
}

const lines = [];
lines.push('# Generated long document', '');
for (let k = 0; lines.length < requested; k++) {
  for (const line of block(k)) {
    lines.push(line);
  }
}

// Exit quietly when the consumer closes the pipe early (e.g. `| head`).
process.stdout.on('error', (err) => {
  if (err.code === 'EPIPE') process.exit(0);
  throw err;
});

process.stdout.write(lines.slice(0, requested).join('\n') + '\n');
