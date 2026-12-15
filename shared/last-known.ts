import type { z } from "zod";
import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";

/**
 * a-client-restart-never-blanks-follow-up (invariant 213). Paseo can stop and start a plugin's client at any time: a
 * plugin reload, a reconnect with a new client, and on Paseo 0.19.0 to 0.20.2's web app every popstate navigation
 * (browser Back, Workspace Switcher's fallback; 0.20.3 keeps the client through those). The new client used to start with empty stores, so the header button, the pill, the
 * sidebar badge, Home and the workspace view vanished or drew empty until the worker's feeds answered (seconds on a
 * busy host). Each store now keeps its last state when the client stops or the app goes to the background, and the
 * next client draws from it on its first frame; the feeds' first events then replace it.
 *
 * a-phone-open-draws-the-last-sidebar (invariant 873): the records outlive the app, not just the tab. They used to live in
 * sessionStorage, which Paseo's phone app (React Native) doesn't have, so every phone open started with an empty
 * sidebar until the worker answered, and a new browser tab did too. They now live in persistent device storage:
 * localStorage on web and desktop, and Follow-up's device settings document (`follow-up-last-known`, Paseo's native
 * storage) on the phone (client/last-known.ts, client/kept-sync.ts).
 *
 * Pure: the record's shape, its size bounds and its checks.
 */

/** Bump when a kept value's meaning changes in a way its schema can't tell. */
export const LAST_KNOWN_FORMAT = 2;
/** Versioned: a format whose keys or meaning change gets a new prefix, and the old keys are dropped on start. */
export const LAST_KNOWN_PREFIX = "follow-up:last-known:v2:";
/** The 2.9 and earlier keys (sessionStorage, format 1): removed wherever they are found. */
export const LEGACY_LAST_KNOWN_PREFIX = "follow-up:last-known:";
/**
 * Per store. localStorage holds about 5 MB per origin and Paseo keeps its own state there; the phone keeps every store
 * in one native storage entry (Android's AsyncStorage reads an entry through a 2 MB window). Past this a store keeps
 * nothing.
 */
export const LAST_KNOWN_MAX_CHARS = 400_000;
/** Every store together; a store that would go past it keeps nothing (stores are kept in registration order). */
export const LAST_KNOWN_MAX_TOTAL_CHARS = 900_000;
/**
 * A record older than this is not drawn. Long enough that a phone opened the next morning draws last night's sidebar
 * at once (the feeds replace it within seconds); a record from last week shows the worker's answer instead.
 */
export const LAST_KNOWN_MAX_AGE_MS = 3 * 24 * 3600_000;

/**
 * `host`: the Paseo host (serverId) whose client kept it, when that client knew it. `z`: the value's JSON, deflated and
 * base64-encoded, in place of `value` once it is past `COMPRESS_FROM` chars. The tracked list at a busy developer's
 * scale is megabytes of JSON (2.3 MB for 171 workspaces, the 2026-12-15 measurement) and compresses about 13x; kept
 * raw it is over every cap and nothing draws.
 */
type Record = { format: number; at: number; value?: unknown; z?: string; host?: string };
const COMPRESS_FROM = 16_000;

/** The stored text for `value`, or null when there is nothing to keep or it is too large to keep, even compressed. */
export function encodeLastKnown(value: unknown, now: number, maxChars = LAST_KNOWN_MAX_CHARS, host: string | null = null): string | null {
  if (value === null || value === undefined) return null;
  let text: string;
  try {
    const json = JSON.stringify(value);
    if (json === undefined) return null;
    const body = json.length >= COMPRESS_FROM ? { z: toBase64(deflateSync(strToU8(json), { level: 6 })) } : { value };
    text = JSON.stringify({ format: LAST_KNOWN_FORMAT, at: now, ...body, ...(host ? { host } : {}) } satisfies Record);
  } catch { return null; }
  return text.length <= maxChars ? text : null;
}

/**
 * The kept value if it is this format, recent, kept for this host and still matches `schema` (a Follow-up update can
 * change a shape). A record and a reader that both know their host must name the same one: the desktop app switching
 * from one host to another in the same page never draws the first host's lists under the second. When either side
 * doesn't know its host, one host per page is assumed, as `lastKnownAllowed` already ensures.
 */
export function decodeLastKnown<S extends z.ZodTypeAny>(text: string | null, schema: S, now: number, maxAgeMs = LAST_KNOWN_MAX_AGE_MS, host: string | null = null): z.output<S> | null {
  if (!text) return null;
  let record: Partial<Record>;
  try { record = JSON.parse(text) as Partial<Record>; } catch { return null; }
  if (!record || record.format !== LAST_KNOWN_FORMAT || typeof record.at !== "number" || now - record.at > maxAgeMs || record.at - now > 60_000) return null;
  if (host && typeof record.host === "string" && record.host !== host) return null;
  let value: unknown = record.value;
  if (typeof record.z === "string") { try { value = JSON.parse(strFromU8(inflateSync(fromBase64(record.z)))); } catch { return null; } }
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** The host a stored record was kept for, or null (none named, or not a record). */
export function keptHost(text: string | null): string | null {
  if (!text) return null;
  try { const h = (JSON.parse(text) as { host?: unknown }).host; return typeof h === "string" ? h : null; } catch { return null; }
}

/** The serverId in a Paseo route (`/h/<serverId>/…`), or null. */
export function routeHost(pathname: string | null | undefined): string | null {
  const m = /^\/h\/([^/?#]+)/.exec(pathname ?? "");
  if (!m) return null;
  try { return decodeURIComponent(m[1]!); } catch { return null; }
}

/**
 * Whose state is kept. One page can run Follow-up for several hosts (the desktop app with two hosts): their clients
 * can't tell their own record from another host's, so with more than one alive nothing is drawn from or kept, and
 * what was kept is dropped.
 */
export function lastKnownAllowed(aliveClients: number): boolean {
  return aliveClients <= 1;
}

// Base64 by hand: Hermes (the phone app) has no reliable btoa/atob, and the phone's storage keeps text, not bytes.
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_INDEX = (() => { const t = new Int16Array(128).fill(-1); for (let i = 0; i < 64; i++) t[B64.charCodeAt(i)] = i; return t; })();
export function toBase64(bytes: Uint8Array): string {
  const parts: string[] = []; let chunk = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    chunk += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (i + 1 < bytes.length ? B64[(n >> 6) & 63]! : "=") + (i + 2 < bytes.length ? B64[n & 63]! : "=");
    if (chunk.length >= 8192) { parts.push(chunk); chunk = ""; }
  }
  parts.push(chunk);
  return parts.join("");
}
export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, "");
  const out = new Uint8Array(Math.floor(clean.length * 3 / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64_INDEX[clean.charCodeAt(i)]!, b = B64_INDEX[clean.charCodeAt(i + 1)]!, c = i + 2 < clean.length ? B64_INDEX[clean.charCodeAt(i + 2)]! : 0, d = i + 3 < clean.length ? B64_INDEX[clean.charCodeAt(i + 3)]! : 0;
    if (a < 0 || b < 0 || c < 0 || d < 0) throw new Error("not base64");
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    out[o++] = (n >> 16) & 255; if (i + 2 < clean.length) out[o++] = (n >> 8) & 255; if (i + 3 < clean.length) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}
