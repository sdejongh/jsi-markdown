/**
 * Validation of bridge request parameters. Every failure throws an
 * `McpToolError` whose message is returned verbatim to the AI agent, so
 * messages say what was wrong and how to fix it.
 */

export class McpToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpToolError";
  }
}

export type Params = Record<string, unknown>;

export function fail(message: string): never {
  throw new McpToolError(message);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describe(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return typeof value === "string" ? "a string" : `a ${typeof value}`;
}

/** Reject parameters the tool does not know (catches typos such as `documentId`). */
export function onlyKeys(params: Params, allowed: readonly string[], where = "parameter"): void {
  for (const key of Object.keys(params)) {
    if (!allowed.includes(key)) {
      fail(`Unknown ${where} "${key}". Expected: ${allowed.length ? allowed.join(", ") : "no parameters"}.`);
    }
  }
}

export function optString(params: Params, key: string, options: { max?: number; nonEmpty?: boolean } = {}): string | undefined {
  const value = params[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") fail(`"${key}" must be a string, got ${describe(value)}.`);
  if (options.nonEmpty && value.length === 0) fail(`"${key}" must not be empty.`);
  if (options.max !== undefined && value.length > options.max) fail(`"${key}" is too long (maximum ${options.max} characters).`);
  return value;
}

export function reqString(params: Params, key: string, options: { max?: number; nonEmpty?: boolean } = {}): string {
  const value = optString(params, key, options);
  if (value === undefined) fail(`Missing required parameter "${key}".`);
  return value;
}

export function optBool(params: Params, key: string): boolean | undefined {
  const value = params[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") fail(`"${key}" must be true or false, got ${describe(value)}.`);
  return value;
}

export function optInt(params: Params, key: string, options: { min?: number; max?: number } = {}): number | undefined {
  const value = params[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value)) fail(`"${key}" must be an integer, got ${JSON.stringify(value)}.`);
  if (options.min !== undefined && value < options.min) fail(`"${key}" must be at least ${options.min}, got ${value}.`);
  if (options.max !== undefined && value > options.max) fail(`"${key}" must be at most ${options.max}, got ${value}.`);
  return value;
}

export function reqInt(params: Params, key: string, options: { min?: number; max?: number } = {}): number {
  const value = optInt(params, key, options);
  if (value === undefined) fail(`Missing required parameter "${key}".`);
  return value;
}

export function optNumber(params: Params, key: string, options: { min?: number; max?: number } = {}): number | undefined {
  const value = params[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) fail(`"${key}" must be a number, got ${JSON.stringify(value)}.`);
  if (options.min !== undefined && value < options.min) fail(`"${key}" must be at least ${options.min}, got ${value}.`);
  if (options.max !== undefined && value > options.max) fail(`"${key}" must be at most ${options.max}, got ${value}.`);
  return value;
}

export function optEnum<T extends string>(params: Params, key: string, values: readonly T[]): T | undefined {
  const value = params[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || !(values as readonly string[]).includes(value)) {
    fail(`"${key}" must be one of ${values.map((v) => JSON.stringify(v)).join(", ")}, got ${JSON.stringify(value)}.`);
  }
  return value as T;
}

export function reqEnum<T extends string>(params: Params, key: string, values: readonly T[]): T {
  const value = optEnum(params, key, values);
  if (value === undefined) fail(`Missing required parameter "${key}" (one of ${values.join(", ")}).`);
  return value;
}

export function optObject(params: Params, key: string): Params | undefined {
  const value = params[key];
  if (value === undefined || value === null) return undefined;
  if (!isPlainObject(value)) fail(`"${key}" must be an object, got ${describe(value)}.`);
  return value;
}

/** Convert "\r\n" and "\r" to "\n": documents always use "\n" in memory. */
export function normalizeEol(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}
