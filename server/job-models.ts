import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { codexRequest } from "./codex-hooks";

/**
 * Any model Settings offers can run a job (an-offered-model-can-run-a-job, docs/ai-roles.md#ai-jobs). A job's CLI runs
 * with the developer's setup left out (no tools, hooks, skills or MCP servers), but a model can come from that setup:
 * an endpoint in Claude Code's settings.json, a `model_provider` in Codex's config.toml, a Pi extension. Paseo lists
 * those models, so each CLI gets back exactly the part that says where its models live, and nothing else. Without it a
 * job either fails or, worse, sends its prompt to the CLI's default endpoint instead of the developer's own.
 */

// ---------- Claude Code: the endpoint in settings.json ----------

/** settings.json `env` entries that say where models live and how to reach them. No others are passed on. */
const CLAUDE_ENDPOINT_ENV = /^(ANTHROPIC_[A-Z0-9_]+|CLAUDE_CODE_(USE|SKIP)_[A-Z0-9_]+|CLAUDE_CODE_OAUTH_TOKEN|AWS_[A-Z0-9_]+|CLOUD_ML_REGION|VERTEX_[A-Z0-9_]+|GOOGLE_(APPLICATION_CREDENTIALS|CLOUD_PROJECT)|HTTPS?_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS)$/;
/** settings.json keys that fetch the endpoint's credentials, or map a model's name to the endpoint's own. */
const CLAUDE_ENDPOINT_SETTINGS = ["apiKeyHelper", "awsAuthRefresh", "awsCredentialExport", "gcpAuthRefresh", "modelOverrides"] as const;

export type ClaudeEndpoint = { env: Record<string, string>; settings: Record<string, unknown> };
/** The endpoint part of the settings.json this Claude Code reads (CLAUDE_CONFIG_DIR, else ~/.claude). None: empty. */
export async function claudeEndpoint(env: NodeJS.ProcessEnv): Promise<ClaudeEndpoint> {
  const out: ClaudeEndpoint = { env: {}, settings: {} };
  let file: Record<string, unknown> | null;
  try { file = JSON.parse(await readFile(join(env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), ".claude"), "settings.json"), "utf8")); } catch { return out; }
  if (!file || typeof file !== "object") return out;
  for (const [k, v] of Object.entries(file.env && typeof file.env === "object" ? file.env : {})) if (typeof v === "string" && CLAUDE_ENDPOINT_ENV.test(k)) out.env[k] = v;
  for (const k of CLAUDE_ENDPOINT_SETTINGS) if (file[k] !== undefined) out.settings[k] = file[k];
  return out;
}

// ---------- Codex: the model provider in config.toml ----------

export type CodexEndpoint = { args: string[]; env: Record<string, string> };
const NONE: CodexEndpoint = { args: [], env: {} };

/** A JSON value as TOML (`-c key=<TOML>`): JSON strings are TOML strings; tables go inline with quoted keys. */
function toml(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(toml).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.entries(v).filter(([, x]) => x !== null && x !== undefined).map(([k, x]) => `${JSON.stringify(k)}=${toml(x)}`).join(",")}}`;
  return JSON.stringify(v);
}

/** The `-c` flags that name one model provider. A key or header value written in the config goes by environment variable, never on the command line. */
export function codexProviderArgs(id: string, provider: Record<string, unknown>): CodexEndpoint {
  const { experimental_bearer_token: token, http_headers: headers, ...rest } = provider;
  const env: Record<string, string> = {};
  if (typeof token === "string" && token) { env.FOLLOW_UP_CODEX_KEY = token; rest.env_key = "FOLLOW_UP_CODEX_KEY"; }
  if (headers && typeof headers === "object") {
    const named = Object.entries(headers).filter((h): h is [string, string] => typeof h[1] === "string");
    named.forEach(([, v], i) => { env[`FOLLOW_UP_CODEX_HEADER_${i}`] = v; });
    rest.env_http_headers = { ...(rest.env_http_headers as object | null ?? {}), ...Object.fromEntries(named.map(([k], i) => [k, `FOLLOW_UP_CODEX_HEADER_${i}`])) };
  }
  return { args: ["-c", `model_provider=${toml(id)}`, "-c", `model_providers=${toml({ [id]: rest })}`], env };
}

/**
 * Where this Codex's models live. A custom provider with an OPENAI_BASE_URL gets the same model provider Paseo gives
 * its sessions. Otherwise config.toml's, as Codex itself reads it (`config/read`), asked only when the file names one.
 * When Codex can't say, the job fails: its prompt never goes to the default endpoint instead.
 */
export async function codexEndpoint(o: { provider: string; command: string; prefix: string[]; env: NodeJS.ProcessEnv; own: Record<string, string> }): Promise<CodexEndpoint> {
  const base = o.own.OPENAI_BASE_URL?.trim().replace(/\/+$/, "");
  if (base) return codexProviderArgs(o.provider, { name: o.provider, base_url: base.endsWith("/v1") ? base : `${base}/v1`, wire_api: "responses", ...(o.own.OPENAI_API_KEY?.trim() ? { env_key: "OPENAI_API_KEY", requires_openai_auth: false } : {}) });
  const home = o.env.CODEX_HOME?.trim() || join(homedir(), ".codex");
  const text = await readFile(join(home, "config.toml"), "utf8").catch(() => "");
  if (!/^\s*(model_provider|openai_base_url)\s*=/m.test(text)) return NONE;
  const read = await codexRequest<{ config?: { model_provider?: unknown; model_providers?: Record<string, unknown> | null; openai_base_url?: unknown } }>(
    { codexHome: home, command: o.command, prefix: o.prefix, env: o.env }, "config/read", {});
  const config = read?.config;
  if (!config) throw new Error("Codex didn't say which model provider its config uses. Update Codex, or pick another model in Settings → Agents.");
  const out: CodexEndpoint = typeof config.openai_base_url === "string" ? { args: ["-c", `openai_base_url=${toml(config.openai_base_url)}`], env: {} } : { args: [], env: {} };
  const id = config.model_provider;
  if (typeof id !== "string" || !id) return out;
  const table = config.model_providers?.[id];
  if (!table || typeof table !== "object") return { ...out, args: [...out.args, "-c", `model_provider=${toml(id)}`] };
  const named = codexProviderArgs(id, table as Record<string, unknown>);
  return { args: [...out.args, ...named.args], env: named.env };
}

// ---------- Pi: a model an extension adds ----------

/** From this Pi on, `--no-tools` also takes an extension's tools away. Before it, only Pi's own. */
export const PI_NO_TOOLS_COVERS_EXTENSIONS = [0, 68, 0] as const;
/** From this Pi on, `--no-mcp` exists (an older one refuses the flag). */
const PI_NO_MCP = [1, 0, 4] as const;
/** How long "this model needs an extension" (or doesn't) is kept; a job that fails on its model drops it at once. */
export const PI_NEEDS_MS = 6 * 60 * 60_000;

type Version = readonly [number, number, number];
export function piVersion(text: string): Version | null { const m = /(\d+)\.(\d+)\.(\d+)/.exec(text); return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null; }
const atLeast = (v: Version, min: Version) => (v[0] - min[0] || v[1] - min[1] || v[2] - min[2]) >= 0;

/** The models `pi --list-models` prints, as Paseo names them ("provider/id"): a header row, then one model per row. */
export function piListed(text: string): Set<string> {
  const rows = text.split("\n").map(l => l.trim().split(/\s{2,}/));
  const start = rows.findIndex(r => r[0] === "provider" && r[1] === "model");
  return new Set(start < 0 ? [] : rows.slice(start + 1).filter(r => r.length > 2).map(r => `${r[0]}/${r[1]}`));
}

/** Both streams of a short Pi command: older versions print these answers on stderr. */
function ask(command: string, args: string[], env: NodeJS.ProcessEnv, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => execFile(command, args, { env, signal, timeout: 30_000, maxBuffer: 8_000_000 }, (e, stdout, stderr) => e ? reject(e) : resolve(`${stdout}\n${stderr}`)).stdin?.end());
}

export type PiPlan = { extensions: false } | { extensions: true; noMcp: boolean };
const needs = new Map<string, { at: number; plan: PiPlan }>();
/**
 * Whether this model runs only with the developer's extensions loaded: Pi without them doesn't list it. Asked rather
 * than tried, because Pi takes an unknown id on a known provider as a custom model and calls that provider with it.
 */
export async function piPlan(o: { command: string; prefix: string[]; model: string; env: NodeJS.ProcessEnv; signal: AbortSignal; now?: number }): Promise<PiPlan> {
  if (!o.model.includes("/")) return { extensions: false };
  const now = o.now ?? Date.now();
  const key = piKey(o);
  const kept = needs.get(key);
  if (kept && now - kept.at >= 0 && now - kept.at < PI_NEEDS_MS) return kept.plan;
  const listed = piListed(await ask(o.command, [...o.prefix, "--list-models", "--no-extensions"], o.env, o.signal));
  let plan: PiPlan = { extensions: false };
  if (!listed.has(o.model)) {
    const text = await ask(o.command, [...o.prefix, "--version"], o.env, o.signal);
    const version = piVersion(text);
    if (!version || !atLeast(version, PI_NO_TOOLS_COVERS_EXTENSIONS)) throw new ModelError(`it comes from a Pi extension, and Follow-up can take an extension's tools away only on Pi ${PI_NO_TOOLS_COVERS_EXTENSIONS.join(".")} or later. Update Pi`);
    plan = { extensions: true, noMcp: atLeast(version, PI_NO_MCP) };
  }
  needs.set(key, { at: now, plan });
  return plan;
}
const piKey = (o: { command: string; prefix: string[]; model: string; env: NodeJS.ProcessEnv }) => JSON.stringify([o.command, o.prefix, o.model, o.env.PI_CODING_AGENT_DIR ?? null]);
export function forgetPiPlan(o: { command: string; prefix: string[]; model: string; env: NodeJS.ProcessEnv }): void { needs.delete(piKey(o)); }

// ---------- a job that failed on its model ----------

/** The model itself can't run (it isn't there, or this account can't use it); the message is the cause alone. */
export class ModelError extends Error { constructor(cause: string) { super(cause); this.name = "ModelError"; } }

const MODEL_PROBLEM = /model_not_found|unknown model|invalid model|no such model|no models? (available|match)|no api key (found )?for|\bmodel\b.{0,120}?(not found|(does ?n.t|does not|may not) exist|not supported|n.t supported|not available|is unavailable|(no|not have|n.t have) access)/i;
/** The line of a CLI's output that says its model can't run, or null. */
export function modelProblem(error: unknown): string | null {
  if (error instanceof ModelError) return error.message;
  const text = `${(error as Error)?.message ?? error}\n${(error as { output?: string })?.output ?? ""}`;
  const line = text.split("\n").find(l => MODEL_PROBLEM.test(l));
  return line ? line.replace(/^.*?returned no reply: /, "").replace(/^(\w+ exited [^:]+: )?(Error: )?/i, "").replace(/\s*Use --list-models.*$/, "").trim().replace(/\.$/, "").slice(0, 200) : null;
}
