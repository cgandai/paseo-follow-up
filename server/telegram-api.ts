/**
 * The few Telegram Bot API calls Follow-up makes (docs/channels.md#telegram). Outbound HTTPS only: Follow-up never
 * opens a port or sets a webhook; messages come in through long polling (`server/telegram-poller.ts`).
 *
 * The bot token is part of every request URL, so it never leaves this module: errors carry Telegram's status and
 * description with the token cut out, never the URL. Tests point `base` at a local fake (tests/support/fake-telegram.ts);
 * nothing in tests or CI calls the real API.
 */

export const TELEGRAM_API = "https://api.telegram.org";

export type TgUser = { id: number; is_bot: boolean; first_name: string; last_name?: string; username?: string; language_code?: string };
export type TgChat = { id: number; type: "private" | "group" | "supergroup" | "channel"; title?: string; username?: string; first_name?: string };
export type TgMessage = { message_id: number; date: number; chat: TgChat; from?: TgUser; text?: string; message_thread_id?: number; reply_to_message?: TgMessage };
export type TgCallbackQuery = { id: string; from: TgUser; message?: TgMessage; data?: string };
export type TgUpdate = { update_id: number; message?: TgMessage; edited_message?: TgMessage; callback_query?: TgCallbackQuery };

export type SendOptions = { parse_mode?: "HTML"; reply_to_message_id?: number; message_thread_id?: number; disable_notification?: boolean; link_preview_options?: { is_disabled?: boolean }; reply_markup?: unknown };

/** A refused or failed call. `status` 0 means no HTTP answer (network, timeout, abort). */
export class TelegramError extends Error {
  constructor(readonly status: number, readonly description: string, readonly retryAfterS: number | null = null) {
    super(status ? `Telegram answered ${status}: ${description}` : description);
    this.name = "TelegramError";
  }
  get unauthorized() { return this.status === 401 || this.status === 404; }
  get conflict() { return this.status === 409; }
}

export type TelegramApi = {
  getMe(signal?: AbortSignal): Promise<TgUser>;
  getUpdates(args: { offset?: number; timeout: number; allowed_updates?: string[] }, signal?: AbortSignal): Promise<TgUpdate[]>;
  sendMessage(chatId: number, text: string, options?: SendOptions, signal?: AbortSignal): Promise<TgMessage>;
};

/** Text with every copy of `secret` cut out, for errors and logs. */
export function redact(text: string, secret: string): string {
  return secret ? text.split(secret).join("<token>") : text;
}

export function telegramApi({ token, base = TELEGRAM_API, fetch = globalThis.fetch, timeoutMs = 15_000 }: {
  token: string; base?: string; fetch?: typeof globalThis.fetch;
  /** The limit for one call on top of its own long-poll timeout. */
  timeoutMs?: number;
}): TelegramApi {
  const call = async <T>(method: string, body: Record<string, unknown>, signal: AbortSignal | undefined, waitS = 0): Promise<T> => {
    // One controller for both the caller's stop and this call's limit (the plain API, so any Node the host runs has it).
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs + waitS * 1000);
    const stop = () => controller.abort();
    if (signal?.aborted) controller.abort(); else signal?.addEventListener("abort", stop, { once: true });
    let response: Response;
    try {
      response = await fetch(`${base}/bot${token}/${method}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: controller.signal,
      });
    } catch (error) {
      if (signal?.aborted) throw new TelegramError(0, "Stopped.");
      throw new TelegramError(0, timedOut ? `No answer from Telegram in ${Math.round(timeoutMs / 1000 + waitS)} s.` : `Couldn't reach Telegram (${redact(String((error as Error)?.message ?? error), token)}).`);
    } finally { clearTimeout(timer); signal?.removeEventListener("abort", stop); }
    const json = await response.json().catch(() => null) as { ok?: boolean; result?: T; description?: string; parameters?: { retry_after?: number } } | null;
    if (!response.ok || !json?.ok) {
      const description = redact(String(json?.description ?? response.statusText ?? "no description"), token).slice(0, 300);
      throw new TelegramError(response.status || 500, description, json?.parameters?.retry_after ?? null);
    }
    return json.result as T;
  };
  return {
    getMe: signal => call<TgUser>("getMe", {}, signal),
    getUpdates: (args, signal) => call<TgUpdate[]>("getUpdates", args, signal, args.timeout),
    sendMessage: (chatId, text, options = {}, signal) => call<TgMessage>("sendMessage", { chat_id: chatId, text, ...options }, signal),
  };
}
