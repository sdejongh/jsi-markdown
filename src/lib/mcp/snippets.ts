/**
 * Ready-to-paste client configuration (pure, so it is unit-tested).
 * Syntax checked against the Claude Code MCP documentation
 * (`claude mcp add --transport http <name> <url> --header ...`,
 * `claude mcp add --transport stdio <name> -- <command> [args]`,
 * `.mcp.json` / `mcpServers` entries with `type: "http"`, `url`, `headers`
 * or `command`, `args`).
 */
export interface McpClientSnippet {
  /** Client name, e.g. "Claude Code", "Claude Desktop", "Generic (HTTP)". */
  client: string;
  /** What to do with the snippet (i18n key). */
  hint: string;
  /** "shell" for a command line, "json" for a config file fragment. */
  language: "shell" | "json";
  code: string;
}

export const SERVER_NAME = "jsi-markdown";
export const STDIO_FLAG = "--mcp-stdio";

/** Quote a command line argument for POSIX shells, PowerShell and cmd alike when possible. */
export function shellQuote(value: string, platform: "windows" | "posix"): string {
  if (/^[\w@%+=:,./\\-]+$/.test(value)) return value;
  if (platform === "windows") return `"${value.replace(/"/g, '""')}"`;
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function buildSnippets(input: {
  url: string;
  token: string;
  executablePath: string | null;
  platform: "windows" | "posix";
}): McpClientSnippet[] {
  const { url, token, executablePath, platform } = input;
  const authorization = `Bearer ${token}`;
  const snippets: McpClientSnippet[] = [
    {
      client: "Claude Code",
      hint: "mcp.snippet.claudeCode",
      language: "shell",
      code: `claude mcp add --transport http ${SERVER_NAME} ${url} --header ${shellQuote(`Authorization: ${authorization}`, platform)}`,
    },
    {
      client: "Generic (HTTP)",
      hint: "mcp.snippet.http",
      language: "json",
      code: JSON.stringify(
        { mcpServers: { [SERVER_NAME]: { type: "http", url, headers: { Authorization: authorization } } } },
        null,
        2,
      ),
    },
  ];
  if (executablePath) {
    snippets.push(
      {
        client: "Claude Desktop / stdio",
        hint: "mcp.snippet.stdio",
        language: "json",
        code: JSON.stringify({ mcpServers: { [SERVER_NAME]: { command: executablePath, args: [STDIO_FLAG] } } }, null, 2),
      },
      {
        client: "Claude Code (stdio)",
        hint: "mcp.snippet.claudeCodeStdio",
        language: "shell",
        code: `claude mcp add --transport stdio ${SERVER_NAME} -- ${shellQuote(executablePath, platform)} ${STDIO_FLAG}`,
      },
    );
  }
  return snippets;
}
