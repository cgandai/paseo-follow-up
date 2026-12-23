import { lstat, readFile, realpath, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { writeFileAtomic } from "./atomic-write";
import { appKey, SlackSocket, type Envelope, type SocketLike } from "./slack-socket";
import { slackContent, type SlackContent } from "./slack-content";
import { redactAll, SlackError, slackApi, worthRetry, SLACK_API, type SlackApi, type SlackAuth } from "./slack-api";
import { UnreadableVoice } from "./slack-voice";
import { TRANSPORT_OFF, type SlackStatus } from "../shared/channel";
import { APP_ID, APP_TOKEN_SHAPE, BOT_TOKEN_SHAPE, MEMBER_ID, SLACK_APP_TOKEN, SLACK_BOT_TOKEN, TEAM_ID, slackBackoffReason, slackDmLink, slackManifest, slackSenderIs } from "../shared/slack";
import { slackConnectAsk } from "../shared/agent-text.mjs";

/**
 * The Slack channel (docs/channels.md#slack): the two tokens Follow-up keeps, the one member it answers, and which
 * envelopes count.
 *
 * - **The tokens.** Connect reads two secret files once (the secret-request flow writes them under Paseo's secrets
 *   folder): the app-level token (`xapp-`, Socket Mode) and the bot token (`xoxb-`, sending). It checks the bot token
 *   with Slack (`auth.test`), opens one Socket Mode URL with the app token, and keeps 0600 copies at `slack/app-token`
 *   and `slack/bot-token`. Only this module and the socket read them: never returned, logged, synced, exported or put
 *   in a report. Disconnect deletes them.
 * - **One user (invariant `slack-answers-one-user`).** The line answers exactly one member (`user`) of the workspace
 *   the bot token belongs to, in a DM with the app. Anything else (another member, another workspace, a channel, a
 *   bot, the app's own echo, or anything before a member is set) gets no reply and no processing: only a count.
 */

export const APP_TOKEN_FILE = "app-token";
export const BOT_TOKEN_FILE = "bot-token";
const LINE_FILE = "line.json";
const JOURNAL_FILE = "inbox.json";
/** A send for a member who is no longer the line's: it never goes. */
export class MemberChanged extends Error {
  constructor() { super("The line's member changed: nothing meant for the member before is sent."); this.name = "MemberChanged"; }
}
/** How many redirects a clip download follows (each one checked). */
const CLIP_HOPS = 3;
/** The local fake Slack's host (tests): the one place a clip may come over plain HTTP. */
const LOOPBACK = /^(127\.0\.0\.1|localhost|\[::1\])$/;

type Line = {
  version: 1;
  /** The workspace the bot token belongs to, and the bot user (its own messages are never the developer's). */
  team: { id: string; name: string } | null;
  bot: { userId: string; key: string } | null;
  /** The app id Slack's hello carried. */
  app: string | null;
  /** The one member the line answers. */
  user: string | null;
  dropped: { count: number; lastAt: number | null };
};
const EMPTY: Line = { version: 1, team: null, bot: null, app: null, user: null, dropped: { count: 0, lastAt: null } };

/** A DM from the developer, as the rest of Follow-up sees it. */
export type SlackMessage = { channel: "slack"; key: string; dm: string; ts: string; threadTs: string | null; user: string; text: string; at: number; clip?: SlackClip | null } & Partial<Omit<SlackContent, "text">>;
/** A voice clip attached to the developer's DM: where Slack serves it (with the bot token) and its declared size. */
export type SlackClip = { id: string; url: string; size: number; mimetype: string; /** Someone else recorded it: its words are theirs, a forwarded message's. */ theirs?: true };
/**
 * The clip of a message's files: the first audio file (Slack's recorder marks its clips slack_audio). `sender`: who sent
 * the message. A file Slack doesn't say they uploaded is someone else's voice (a clip shared from another chat).
 */
export function clipOf(files: unknown, sender: string): SlackClip | null {
  if (!Array.isArray(files)) return null;
  for (const f of files as Record<string, unknown>[]) {
    const mimetype = String(f?.mimetype ?? ""), url = f?.url_private_download ?? f?.url_private;
    if ((mimetype.startsWith("audio/") || f?.subtype === "slack_audio") && typeof url === "string" && typeof f?.id === "string")
      return { id: f.id, url, size: Number(f.size) || 0, mimetype, ...(f.user === sender ? {} : { theirs: true as const }) };
  }
  return null;
}
/** A button the developer pressed under one of the app's messages. */
export type SlackPress = { channel: "slack"; key: string; dm: string; ts: string; user: string; value: string };

export type SlackChannelOptions = {
  /** `plugin-data/follow-up/slack`. */
  directory: string;
  /** Paseo's secrets folder: connect reads only files under it. */
  secretsDirectory: string;
  base?: string;
  fetch?: typeof globalThis.fetch;
  open?: (url: string) => SocketLike;
  onMessage?: (message: SlackMessage) => Promise<void>;
  onPress?: (press: SlackPress) => Promise<void>;
  /** Whether ffmpeg runs on this host (AAC clips), or null while unknown: it returns at once and starts the one check. */
  ffmpeg?: () => boolean | null;
  log?: (line: string) => void;
  now?: () => number;
  socket?: { backoff?: { min: number; max: number }; helloMs?: number };
};

/** The app has no files:read scope (made before voice): the developer is told how to add it. */
export class MissingFilesScope extends Error {
  constructor() { super("Voice clips need the files:read scope"); this.name = "MissingFilesScope"; }
}

export class SlackChannel {
  readonly socket: SlackSocket;
  private line: Line | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly now: () => number;
  constructor(private readonly o: SlackChannelOptions) {
    this.now = o.now ?? Date.now;
    this.socket = new SlackSocket({
      token: () => this.appToken(), journalFile: join(o.directory, JOURNAL_FILE), log: o.log, now: this.now, open: o.open,
      api: token => this.api(token), onEnvelope: envelope => this.handle(envelope), onHello: app => void this.hello(app), ...o.socket,
    });
  }

  start(): void { this.socket.start(); }
  stop(): Promise<void> { return this.socket.stop(); }

  /** The Web API for `token`. Only this module and the socket hold a token. */
  api(token: string): SlackApi { return slackApi({ token, base: this.o.base ?? process.env.FOLLOW_UP_SLACK_API ?? SLACK_API, fetch: this.o.fetch }); }

  private async kept(file: string, shape: RegExp): Promise<string | null> {
    try { const t = (await readFile(join(this.o.directory, file), "utf8")).trim(); return shape.test(t) ? t : null; } catch { return null; }
  }
  async appToken(): Promise<string | null> { return this.kept(APP_TOKEN_FILE, APP_TOKEN_SHAPE); }
  async botToken(): Promise<string | null> { return this.kept(BOT_TOKEN_FILE, BOT_TOKEN_SHAPE); }

  /**
   * Run `fn` with the bot token's API; null when not connected. Errors come back with every token cut out. With
   * `member` (who a send is for), `fn` is started under the lock setUser takes, only while that is still the line's
   * member (invariant 1110.2): a member changed at any point before the request goes means it never goes.
   */
  async withApi<T>(fn: (api: SlackApi) => Promise<T>, member?: string | null): Promise<T | null> {
    const bot = await this.botToken();
    if (!bot) return null;
    const app = await this.appToken();
    try {
      if (member === undefined) return await fn(this.api(bot));
      // The request is dispatched (not awaited) under the lock: setUser waits for the dispatch, never for Slack.
      const sent = await this.locked(async () => {
        if ((await this.read()).user !== member) throw new MemberChanged();
        return { request: fn(this.api(bot)) };
      });
      return await sent.request;
    } catch (error) {
      if (error instanceof Error) { error.message = redactAll(error.message, [bot, app]); if (error.stack) error.stack = redactAll(error.stack, [bot, app]); throw error; }
      throw new Error(redactAll(String(error), [bot, app]));
    }
  }

  /**
   * A clip's bytes as they download, with the bot token: only from Slack's file host (or the API's own host, for the
   * local fake), at most `max` bytes by its declared size and again while it streams. Only the developer's clips get
   * here (the one-user rule runs in handle, before onMessage).
   */
  async *download(clip: SlackClip, max: number, signal?: AbortSignal): AsyncGenerator<Uint8Array> {
    if (clip.size > max) throw new UnreadableVoice(`larger than ${Math.round(max / 1024 / 1024)} MB`);
    const url = new URL(clip.url);
    const apiHost = new URL(this.o.base ?? process.env.FOLLOW_UP_SLACK_API ?? SLACK_API).host;
    // The bot token goes only over HTTPS to Slack's file host. Plain HTTP only to the local fake (a loopback API base).
    const slackFile = (u: URL) => u.protocol === "https:" ? u.host === "files.slack.com" || u.host === apiHost
      : u.protocol === "http:" && u.host === apiHost && LOOPBACK.test(u.hostname);
    if (!slackFile(url)) throw new Error("A clip link that isn't Slack's: not downloaded.");
    const bot = await this.botToken();
    if (!bot) throw new Error("Slack isn't connected.");
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 120_000);
    const stop = () => abort.abort();
    signal?.addEventListener("abort", stop, { once: true });
    try {
    // Redirects are followed here, a few hops at most, and each hop is checked before it's asked: the token only ever
    // goes to Slack's file host. Slack's own sign-in page (an app without files:read) means the scope.
    let at = url, res: Response;
    for (let hop = 0; ; hop++) {
      res = await (this.o.fetch ?? fetch)(at, { headers: { authorization: `Bearer ${bot}` }, redirect: "manual", signal: abort.signal }).catch((error: unknown) => {
        throw new Error(`Slack didn't serve the clip: ${redactAll(errorText(error), [bot]).slice(0, 200)}`);
      });
      const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!location) break;
      await res.body?.cancel();
      if (hop >= CLIP_HOPS) throw new Error("Slack sent the clip through too many redirects: not downloaded.");
      const next = new URL(location, at);
      if (!slackFile(next)) {
        if (next.protocol === "https:" && /(^|\.)slack\.com$/.test(next.hostname)) throw new MissingFilesScope();
        throw new Error("A clip link that isn't Slack's: not downloaded.");
      }
      at = next;
    }
    // Without files:read Slack answers with its sign-in page, not the file.
    if (res.status === 401 || res.status === 403 || (res.headers.get("content-type") ?? "").startsWith("text/html")) { await res.body?.cancel(); throw new MissingFilesScope(); }
    if (!res.ok || !res.body) { await res.body?.cancel(); throw new Error(`Slack didn't serve the clip (HTTP ${res.status}).`); }
    if (Number(res.headers.get("content-length") ?? 0) > max) { await res.body.cancel(); throw new UnreadableVoice(`larger than ${Math.round(max / 1024 / 1024)} MB`); }
    let total = 0;
    for await (const piece of res.body as unknown as AsyncIterable<Uint8Array>) {
      total += piece.length;
      if (total > max) throw new UnreadableVoice(`larger than ${Math.round(max / 1024 / 1024)} MB`);
      yield piece;
    }
    } catch (error) {
      if (error instanceof Error) { error.message = redactAll(error.message, [bot]); if (error.stack) error.stack = redactAll(error.stack, [bot]); }
      throw error;
    } finally { clearTimeout(timer); signal?.removeEventListener("abort", stop); abort.abort(); }
  }

  /** The connected app's key (the inbound state is per app), or null. */
  async appKey(): Promise<string | null> { const t = await this.appToken(); return t ? appKey(t) : null; }

  /** The one member and workspace the line answers, once both are set. */
  async developer(): Promise<{ user: string; team: string } | null> {
    const l = await this.read();
    return l.user && l.team ? { user: l.user, team: l.team.id } : null;
  }

  async status(): Promise<SlackStatus> {
    const l = await this.read();
    const connected = !!await this.appToken() && !!await this.botToken() && !!l.team;
    const transport = this.socket.status();
    return {
      connected, team: connected ? l.team : null, app: connected ? l.app : null, user: l.user,
      dmLink: connected ? slackDmLink(l.team?.id, l.app) : null, dropped: l.dropped.count,
      aacVoice: aacVoice(connected ? this.o.ffmpeg?.() ?? null : null),
      setup: !connected || transport.state === "unauthorized" ? { manifest: slackManifest(), ask: slackConnectAsk } : null,
      // The reason as the plain-words key Settings says (slackBackoffReason), or null: Slack's own words stay in lastError.
      transport: connected ? { ...transport, reason: slackBackoffReason(transport.reason) } : { ...TRANSPORT_OFF, state: "off" },
    };
  }

  /**
   * Connect from two secret files (SLACK_APP_TOKEN, SLACK_BOT_TOKEN): read each once, check them with Slack, keep 0600
   * copies. `user` (optional here) sets the one member the line answers. Another workspace than before forgets the
   * member, so a token from elsewhere never inherits who to answer.
   */
  async connect(input: { app_token_file: string; bot_token_file: string; user?: string }): Promise<SlackStatus> {
    const app = await this.readSecret(input.app_token_file, APP_TOKEN_SHAPE, SLACK_APP_TOKEN);
    const bot = await this.readSecret(input.bot_token_file, BOT_TOKEN_SHAPE, SLACK_BOT_TOKEN);
    if (input.user !== undefined && !MEMBER_ID.test(input.user)) throw new Error(memberHelp);
    let auth;
    try { auth = await this.api(bot).authTest(); } catch (error) { throw new Error(`Slack didn't accept the bot token: ${redactAll(errorText(error), [app, bot])}`); }
    if (!TEAM_ID.test(auth.team_id) || !auth.bot_id) throw new Error("That isn't a bot token (xoxb-). Copy the Bot User OAuth Token from the app's OAuth & Permissions page.");
    try { await this.api(app).connectionsOpen(); } catch (error) { throw new Error(`Slack didn't accept the app-level token: ${redactAll(errorText(error), [app, bot])}. Make one under Basic Information, App-Level Tokens, with the connections:write scope.`); }
    await this.locked(async () => {
      const l = await this.read();
      const same = l.team?.id === auth.team_id;
      await writeFileAtomic(join(this.o.directory, APP_TOKEN_FILE), app + "\n", { mode: 0o600, mkdir: true });
      await writeFileAtomic(join(this.o.directory, BOT_TOKEN_FILE), bot + "\n", { mode: 0o600, mkdir: true });
      if (!same || l.bot?.key !== appKey(app)) await rm(join(this.o.directory, JOURNAL_FILE), { force: true });
      const appId = same && l.bot?.key === appKey(app) ? l.app : null;
      await this.save({ ...EMPTY, dropped: l.dropped, team: { id: auth.team_id, name: String(auth.team ?? "").slice(0, 80) || auth.team_id },
        bot: { userId: auth.user_id, key: appKey(app) }, app: appId, user: input.user ?? (same ? l.user : null) });
    });
    this.socket.wake();
    return this.status();
  }

  /** Set the one member the line answers (their member id: Profile, the menu, Copy member ID). */
  async setUser(user: string): Promise<SlackStatus> {
    if (!MEMBER_ID.test(user)) throw new Error(memberHelp);
    await this.locked(async () => { const l = await this.read(); await this.save({ ...l, user }); });
    return this.status();
  }

  /** Delete the kept tokens and the journal; the socket closes. The member is kept for a reconnect to the same workspace. */
  async disconnect(): Promise<SlackStatus> {
    await this.locked(async () => {
      await rm(join(this.o.directory, APP_TOKEN_FILE), { force: true });
      await rm(join(this.o.directory, BOT_TOKEN_FILE), { force: true });
      await rm(join(this.o.directory, JOURNAL_FILE), { force: true });
      const l = await this.read();
      await this.save({ ...EMPTY, user: l.user, team: l.team, dropped: l.dropped });
    });
    this.socket.wake();
    return this.status();
  }

  /** Every text the line sends, last: both tokens always cut out. */
  async outgoing(text: string): Promise<string> {
    return redactAll(text, [await this.appToken(), await this.botToken()]);
  }

  private async hello(app: string | null): Promise<void> {
    if (!app || !APP_ID.test(app)) return;
    await this.locked(async () => { const l = await this.read(); if (l.app !== app) await this.save({ ...l, app }); }).catch(() => undefined);
  }

  /**
   * One envelope from the socket's journal: the developer's DM or press goes on; everything else is counted and
   * dropped with no reply (the one-user rule). A throw leaves the envelope in the journal for another try.
   */
  async handle(envelope: Envelope): Promise<void> {
    const l = await this.read();
    const line = { user: l.user, team: l.team?.id ?? null };
    const p = envelope.payload ?? {};
    if (envelope.type === "events_api") {
      const e = p.event ?? {};
      if (e.type !== "message") return; // not a message (the app subscribes to message.im only): nothing to count
      // The app's own messages echo back as events: never the developer's and never counted.
      if (e.user && e.user === l.bot?.userId) return;
      const edit = typeof e.subtype === "string" && e.subtype !== "file_share" && e.subtype !== "thread_broadcast" && e.subtype !== "me_message";
      const sender = { user: e.user, team: e.team ?? p.team_id, im: e.channel_type === "im", bot: !!e.bot_id || e.subtype === "bot_message" };
      if (edit || slackSenderIs(sender, line) !== "developer") return this.drop();
      await this.o.onMessage?.({ channel: "slack", key: String(p.event_id ?? e.ts), dm: String(e.channel), ts: String(e.ts), threadTs: e.thread_ts ? String(e.thread_ts) : null,
        user: String(e.user), ...slackContent(e), at: Math.round(Number(e.ts) * 1000) || this.now(), clip: clipOf(e.files, String(e.user)) });
      return;
    }
    if (envelope.type === "interactive" && p.type === "block_actions") {
      const action = Array.isArray(p.actions) ? p.actions[0] : null;
      const dm = p.channel?.id ?? p.container?.channel_id;
      const sender = { user: p.user?.id, team: p.user?.team_id ?? p.team?.id, im: typeof dm === "string" && dm.startsWith("D") };
      if (!action || slackSenderIs(sender, line) !== "developer") return this.drop();
      await this.o.onPress?.({ channel: "slack", key: String(p.trigger_id ?? action.action_ts), dm: String(dm), ts: String(p.container?.message_ts ?? p.message?.ts ?? ""), user: String(p.user.id), value: String(action.value ?? "") });
      return;
    }
    if (envelope.type === "slash_commands" || envelope.type === "interactive") return this.drop();
  }

  private async drop(): Promise<void> {
    await this.locked(async () => { const l = await this.read(); await this.save({ ...l, dropped: { count: l.dropped.count + 1, lastAt: this.now() } }); });
  }

  /** A secret's value, only from a regular file under the secrets folder. */
  private async readSecret(path: string, shape: RegExp, name: string): Promise<string> {
    const root = await realpath(this.o.secretsDirectory).catch(() => resolve(this.o.secretsDirectory));
    const full = await realpath(resolve(path)).catch(() => null);
    if (!full || !full.startsWith(root + sep)) throw new Error(`Ask for ${name} with request_secrets and pass the file it wrote (under Paseo's secrets folder).`);
    const info = await lstat(full);
    if (!info.isFile() || info.size > 512) throw new Error(`That secret isn't a ${name} file.`);
    const token = (await readFile(full, "utf8")).trim();
    if (!shape.test(token)) throw new Error(name === SLACK_APP_TOKEN ? "That doesn't look like an app-level token (xapp-...)." : "That doesn't look like a bot token (xoxb-...).");
    return token;
  }

  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }
  private async read(): Promise<Line> {
    if (this.line) return this.line;
    try {
      const l = JSON.parse(await readFile(join(this.o.directory, LINE_FILE), "utf8")) as Line;
      this.line = l?.version === 1 ? { ...EMPTY, ...l, dropped: l.dropped ?? EMPTY.dropped } : { ...EMPTY };
    } catch { this.line = { ...EMPTY }; }
    return this.line;
  }
  private async save(l: Line): Promise<void> {
    await writeFileAtomic(join(this.o.directory, LINE_FILE), JSON.stringify(l), { mkdir: true });
    this.line = l;
  }
}

const memberHelp = "That isn't a Slack member id (U or W, then letters and digits). In Slack: your profile, the menu, Copy member ID.";
/** Never waits on the ffmpeg check (a status reply is fast): unknown reads as null until it settles. */
const aacVoice = (ready: boolean | null): SlackStatus["aacVoice"] => ready === null ? null : ready ? "ready" : "needs-ffmpeg";
const errorText = (error: unknown) => error instanceof SlackError ? error.code : String((error as Error)?.message ?? error);
