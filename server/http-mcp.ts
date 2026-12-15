import { lstat, readFile } from "node:fs/promises";
import { matchRecipe, parseReadTools, type ReadTool } from "../shared/brief-sources";
import { isWriteShaped } from "../shared/source-hosts";
import { mcpEndpointProblem, type McpEndpoint } from "../shared/http-mcp";

/**
 * The HTTP MCP host (sources-need-no-proxy, docs/morning-brief.md#sources): Follow-up's outside reads from one MCP
 * endpoint the developer configured (Settings → Sources → Connections, or `set_compass` `inputs.endpoint`), spoken to
 * in the worker over MCP's Streamable HTTP transport: initialize, `tools/list`, `tools/call`. No agent, no CLI, no
 * process per read. An aggregating endpoint (`<server>__<tool>` like mcpproxy's `/mcp/all`, or `<server>_<tool>`)
 * shows each server as its own source; a plain server's tools belong to one source, `endpoint` (`listedReadTools`).
 *
 * Read-only, like every host: a tool whose `readOnlyHint` is false is never listed, and a write-shaped name is never
 * called (SourceDirectory.read refuses it first, and so does `call`).
 *
 * The key: a file path in settings, never the key. The file must be a regular file (no link) that only its owner can
 * read or write (mode 0600 or 0400); it is read when a session opens and kept only in this object's memory. No log,
 * error or settings view carries it.
 */

export type HttpFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<Response>;

/** The source name of a plain (non-aggregating) endpoint's tools. */
export const PLAIN_SERVER = "endpoint";
/** A reply bigger than this is refused (the CLI host's own bound). */
export const MAX_REPLY_BYTES = 8 * 1024 * 1024;
/** `tools/list` pages followed at most. */
export const MAX_LIST_PAGES = 20;
/** A listing's bound: a dead endpoint costs a discovery this much before the usual hosts serve. */
export const LIST_TIMEOUT_MS = 10_000;
const PROTOCOL = "2025-06-18";

/** The endpoint couldn't be reached or refused the request (not a tool's own error): reads fall back to the usual hosts. */
export class EndpointUnreachable extends Error {
  constructor(readonly reason: unknown) { super((reason as Error)?.message ?? String(reason)); this.name = "EndpointUnreachable"; }
}

export class KeyFileError extends Error { constructor(message: string) { super(message); this.name = "KeyFileError"; } }

/** The key, read from its file after checking the file is a regular file only its owner can read. */
export async function readKeyFile(path: string): Promise<string> {
  let st;
  try { st = await lstat(path); } catch (e) { throw new KeyFileError((e as { code?: string }).code === "ENOENT" ? "The key file doesn't exist." : "The key file can't be read."); }
  if (!st.isFile()) throw new KeyFileError("The key file must be a regular file, not a link or a folder.");
  if ((st.mode & 0o077) !== 0) throw new KeyFileError("The key file must be readable by its owner only (chmod 600).");
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) throw new KeyFileError("The key file must belong to the user Paseo runs as.");
  if (st.size > 16 * 1024) throw new KeyFileError("The key file is too big to hold a key.");
  let key: string;
  try { key = (await readFile(path, "utf8")).trim(); } catch { throw new KeyFileError("The key file can't be read."); }
  if (!key) throw new KeyFileError("The key file is empty.");
  if (/[\r\n\0]/.test(key)) throw new KeyFileError("The key file must hold one line.");
  return key;
}

/** One JSON-RPC message out of a Streamable HTTP reply: plain JSON, or the SSE stream's message with this id. */
export function replyMessage(contentType: string, body: string, id: number): { result?: unknown; error?: { message?: string } } {
  const pick = (m: unknown) => (m && typeof m === "object" && (m as { id?: unknown }).id === id ? m as { result?: unknown; error?: { message?: string } } : null);
  if (/text\/event-stream/i.test(contentType)) {
    for (const event of body.split(/\r?\n\r?\n/)) {
      const data = event.split(/\r?\n/).filter(l => l.startsWith("data:")).map(l => l.slice(5).replace(/^ /, "")).join("\n");
      if (!data) continue;
      try { const m = pick(JSON.parse(data)); if (m) return m; } catch { /* not JSON: skip */ }
    }
    throw new Error("The endpoint's reply had no answer to the request.");
  }
  const parsed = JSON.parse(body) as unknown;
  const m = Array.isArray(parsed) ? parsed.map(pick).find(Boolean) : pick(parsed);
  if (!m) throw new Error("The endpoint's reply had no answer to the request.");
  return m;
}

/** A listed tool: the source it belongs to, and the name to call it by. */
type Listed = { tool: ReadTool; wire: string };

/**
 * `tools/list` → read tools. Each tool's `_meta` (`paseo-mcp-proxy/server`, `paseo-mcp-proxy/tool`) names its
 * server and upstream name exactly when the endpoint gives it; without it, through both aggregating namings:
 * - `<server>__<tool>` (mcpproxy's `/mcp/all`): split at the first `__`; the endpoint's own unprefixed tools are
 *   skipped beside them.
 * - `<server>_<tool>` (one underscore, lowercased; a name that isn't `^[a-z][a-z0-9_]{0,63}$`, like a hyphenated
 *   server id, is normalized and ends in `_<hex>`): the split is ambiguous, so it is inferred (`singleSplit`).
 * - Neither: a plain server's tools, one source (`endpoint`).
 */
export function listedReadTools(tools: readonly unknown[]): Listed[] {
  const rows = tools.filter((t): t is Record<string, unknown> => !!t && typeof t === "object" && typeof (t as { name?: unknown }).name === "string");
  const aggregating = rows.some(t => /^[^_].*?__./.test(t.name as string));
  const named: { row: Record<string, unknown>; server: string; name: string }[] = [];
  // The endpoint says each tool's server and upstream name in `_meta`: exact, so it wins; its own tools (no `_meta`) are skipped.
  if (rows.some(t => metaOf(t))) {
    for (const t of rows) { const m = metaOf(t); if (m) named.push({ row: t, ...m }); }
  } else if (aggregating) {
    for (const t of rows) {
      const wire = (t.name as string).trim(); const at = wire.indexOf("__");
      if (at > 0 && at < wire.length - 2) named.push({ row: t, server: wire.slice(0, at), name: wire.slice(at + 2) });
    }
  } else named.push(...singleSplit(rows));
  const out: Listed[] = [];
  const seen = new Set<string>();
  for (const { row, server, name } of named) {
    if (isWriteShaped(name) || isWriteShaped(row.name as string) || seen.has(`${server}:${name}`)) continue;
    // parseReadTools drops readOnlyHint false and keeps the schema's shape, the mcpproxy host's own rules.
    const [tool] = parseReadTools(JSON.stringify([{ ...row, server_name: server, name }]));
    if (tool) { seen.add(`${server}:${name}`); out.push({ tool, wire: (row.name as string).trim() }); }
  }
  return out;
}

/** The `_meta` keys an endpoint names a tool's server and upstream tool by (the MCP Proxy plugin's endpoint). */
export const META_SERVER = "paseo-mcp-proxy/server", META_TOOL = "paseo-mcp-proxy/tool";
function metaOf(t: Record<string, unknown>): { server: string; name: string } | null {
  const m = t._meta as Record<string, unknown> | undefined;
  const server = typeof m?.[META_SERVER] === "string" ? (m[META_SERVER] as string).trim() : "";
  const name = typeof m?.[META_TOOL] === "string" ? (m[META_TOOL] as string).trim() : "";
  return server && name && server.length <= 200 && name.length <= 200 ? { server, name } : null;
}

const HASHED = /_[0-9a-f]{1,8}$/;
/** Segment prefixes a single-underscore name is tried under (`acme`, `acme_chat`, `acme_chat_search`), at most four segments. */
const PREFIX_SEGMENTS = 4;

/**
 * One-underscore names: which prefix is the server. Every prefix of up to PREFIX_SEGMENTS segments that two tools (or
 * one tool with a recipe fit) share is a candidate; its tools' remainders (the `_<hex>` suffix dropped when every one
 * of them carries it: a normalized server id hashes all its tools) are matched against the recipes. Candidates that
 * fit a recipe claim their tools, longest prefix first; the rest group under their first segment. When nothing fits a
 * recipe, the endpoint is read as one plain server (`endpoint`) with its names as they are, as before.
 */
export function singleSplit(rows: readonly Record<string, unknown>[]): { row: Record<string, unknown>; server: string; name: string }[] {
  const names = rows.map(r => (r.name as string).trim());
  const candidates = new Set<string>();
  for (const n of names) { const seg = n.split("_"); for (let k = 1; k < Math.min(seg.length, PREFIX_SEGMENTS + 1); k++) candidates.add(seg.slice(0, k).join("_")); }
  const remainders = (prefix: string, idx: number[]) => {
    const rest = idx.map(i => names[i].slice(prefix.length + 1));
    return rest.length && rest.every(r => HASHED.test(r) && r.replace(HASHED, "")) ? rest.map(r => r.replace(HASHED, "")) : rest;
  };
  const fit = [...candidates].map(prefix => {
    const idx = names.flatMap((n, i) => n.startsWith(`${prefix}_`) && n.length > prefix.length + 1 ? [i] : []);
    const rest = remainders(prefix, idx);
    const tools: ReadTool[] = idx.map((i, j) => ({ ...(parseReadTools(JSON.stringify([{ ...rows[i], server_name: prefix, name: rest[j] }]))[0] ?? { server: prefix, name: rest[j], description: "", props: [], required: [] }) }));
    return { prefix, idx, rest, recipe: matchRecipe(tools) };
  }).filter(c => c.recipe).sort((a, b) => b.prefix.length - a.prefix.length);
  if (!fit.length) return rows.map((row, i) => ({ row, server: PLAIN_SERVER, name: names[i] }));
  const claimed = new Map<number, { server: string; name: string }>();
  for (const c of fit) {
    if (c.idx.some(i => claimed.has(i))) continue;
    c.idx.forEach((i, j) => claimed.set(i, { server: c.prefix, name: c.rest[j] }));
  }
  return rows.map((row, i) => {
    const got = claimed.get(i);
    if (got) return { row, ...got };
    const at = names[i].indexOf("_");
    return at > 0 ? { row, server: names[i].slice(0, at), name: names[i].slice(at + 1) } : { row, server: PLAIN_SERVER, name: names[i] };
  });
}

/** A tool's reply as text: its text blocks; an error result throws its first line (mcpproxy's map[] wrapping undone). */
export function callText(result: unknown): string {
  const r = (result ?? {}) as { content?: { type?: string; text?: string }[]; isError?: boolean; structuredContent?: unknown };
  const text = (r.content ?? []).map(b => b?.text ?? "").join("\n");
  if (r.isError) throw new Error((text.split("\n").find(l => l.trim()) ?? "The tool returned an error.").slice(0, 200));
  const wrapped = /^\[map\[text:([\s\S]*) type:text\]\]$/.exec(text.trim());
  if (wrapped) return wrapped[1];
  return text || (r.structuredContent !== undefined ? JSON.stringify(r.structuredContent) : "");
}

export class HttpMcpHost {
  private session: { id: string | null; key: string; for: string } | null = null;
  private opening: Promise<void> | null = null;
  private nextId = 1;
  private wire = new Map<string, string>();
  /** Requests sent, for tests. */
  requests = 0;
  constructor(private config: () => Promise<McpEndpoint | null>, private fetcher: HttpFetch = (url, init) => fetch(url, init), private listTimeoutMs = LIST_TIMEOUT_MS) {}

  /** The endpoint in use (null when none is set or it is invalid). */
  async endpoint(): Promise<McpEndpoint | null> {
    const c = await this.config();
    return c && !mcpEndpointProblem(c) ? c : null;
  }

  private headers(c: McpEndpoint, key: string, sessionId: string | null): Record<string, string> {
    const h: Record<string, string> = { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": PROTOCOL };
    h[c.header.toLowerCase()] = c.header.toLowerCase() === "authorization" ? `Bearer ${key}` : key;
    if (sessionId) h["mcp-session-id"] = sessionId;
    return h;
  }

  private async post(c: McpEndpoint, key: string, sessionId: string | null, message: object, timeoutMs: number): Promise<Response> {
    this.requests++;
    return this.fetcher(c.url, { method: "POST", headers: this.headers(c, key, sessionId), body: JSON.stringify(message), signal: timeoutSignal(timeoutMs) });
  }

  private async open(c: McpEndpoint, timeoutMs: number): Promise<void> {
    const key = await readKeyFile(c.keyFile);
    const id = this.nextId++;
    const res = await this.post(c, key, null, { jsonrpc: "2.0", id, method: "initialize", params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "paseo-follow-up", version: "1" } } }, timeoutMs);
    const m = replyMessage(res.headers.get("content-type") ?? "", await body(res), id);
    if (m.error) throw new Error(`The endpoint refused to start a session: ${oneLine(m.error.message)}`);
    const sessionId = res.headers.get("mcp-session-id");
    this.session = { id: sessionId, key, for: sig(c) };
    // The initialized notification: a 202 with no body; its failure doesn't stop a stateless endpoint.
    await this.post(c, key, sessionId, { jsonrpc: "2.0", method: "notifications/initialized" }, timeoutMs).then(r => r.body?.cancel()).catch(() => undefined);
  }

  /** One request on the session; a session the endpoint forgot (404) or a key that changed (401) opens a new one once. */
  private async request(method: string, params: object, timeoutMs: number): Promise<unknown> {
    const c = await this.endpoint();
    if (!c) throw new Error("No MCP endpoint is set.");
    for (let attempt = 0; ; attempt++) {
      if (!this.session || this.session.for !== sig(c)) await (this.opening ??= this.open(c, timeoutMs).finally(() => { this.opening = null; }));
      const s = this.session!;
      const id = this.nextId++;
      const res = await this.post(c, s.key, s.id, { jsonrpc: "2.0", id, method, params }, timeoutMs);
      if ((res.status === 404 || res.status === 401) && attempt === 0) { await res.body?.cancel(); this.session = null; continue; }
      const m = replyMessage(res.headers.get("content-type") ?? "", await body(res), id);
      if (m.error) throw new RpcError(oneLine(m.error.message) || "The endpoint returned an error.");
      return m.result;
    }
  }

  /** Every read tool the endpoint lists (following `nextCursor`). */
  async tools(timeoutMs = this.listTimeoutMs): Promise<ReadTool[]> {
    const all: unknown[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_LIST_PAGES; page++) {
      const r = await this.request("tools/list", cursor ? { cursor } : {}, timeoutMs) as { tools?: unknown[]; nextCursor?: unknown };
      all.push(...(r?.tools ?? []));
      cursor = typeof r?.nextCursor === "string" && r.nextCursor ? r.nextCursor : undefined;
      if (!cursor) break;
    }
    const listed = listedReadTools(all);
    this.wire = new Map(listed.map(l => [`${l.tool.server}:${l.tool.name}`, l.wire]));
    return listed.map(l => l.tool);
  }

  /** One read of a listed tool. */
  async call(server: string, tool: string, args: Record<string, unknown>, timeoutMs: number): Promise<string> {
    if (isWriteShaped(tool)) throw new Error(`${tool} changes things, so Follow-up never calls it.`);
    const wire = this.wire.get(`${server}:${tool}`);
    if (!wire) throw new Error(`${tool} isn't one of ${server}'s read tools.`);
    let result: unknown;
    try { result = await this.request("tools/call", { name: wire, arguments: args }, timeoutMs); }
    catch (e) { throw e instanceof RpcError ? e : new EndpointUnreachable(e); }
    return callText(result);
  }
}

/** AbortSignal.timeout (Node 17.3+; the project's lib types predate it). */
const timeoutSignal = (ms: number): AbortSignal => (AbortSignal as unknown as { timeout(ms: number): AbortSignal }).timeout(ms);
/** The endpoint answered, with a JSON-RPC error: its own words, not a reason to fall back. */
class RpcError extends Error {}
const sig = (c: McpEndpoint) => JSON.stringify([c.url, c.keyFile, c.header]);
const oneLine = (s: unknown) => String(s ?? "").split("\n")[0].slice(0, 200);

async function body(res: Response): Promise<string> {
  if (!res.ok) { await res.body?.cancel(); throw new Error(res.status === 401 || res.status === 403 ? `The endpoint refused the key (HTTP ${res.status}).` : `The endpoint answered HTTP ${res.status}.`); }
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_REPLY_BYTES) { await res.body?.cancel(); throw new Error("The endpoint's reply is too big."); }
  const text = await res.text();
  if (text.length > MAX_REPLY_BYTES) throw new Error("The endpoint's reply is too big.");
  return text;
}
