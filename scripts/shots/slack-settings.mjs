// --only slack-settings: Settings → Agents → Slack (docs/channels.md#slack) in every state, against a local fake Slack
// (tests/support/fake-slack.ts, every id, name and token invented): off (the default: the switch alone, nothing read),
// on and not connected (the steps, the manifest, Connect with the Assistant), connected (the status, who it answers,
// one stranger's message ignored, the DM link, Disconnect), reconnecting, and tokens refused. 1440 light and dark, and
// the phone. Checks: no horizontal overflow; no token on the page. Writes slack-settings.json.
import * as fs from "node:fs/promises";
import { join } from "node:path";

/** The screenshot script's helpers and run state (scripts/screenshots.mjs `kit`), set before the scene runs. */
let kit;
/** The fake Slack's port: chosen before the daemon starts, so FOLLOW_UP_SLACK_API reaches its environment. */
let port = 0;

export default {
  names: ["slack-settings"],
  review: true,
  init: k => {
    kit = k;
    if (!k.only?.includes("slack-settings")) return;
    port = 20_000 + Math.floor(Math.random() * 20_000);
    // The harness drops every FOLLOW_UP_* it inherits and points Slack at a dead port; the script passes this one on.
    process.env.FOLLOW_SHOTS_SLACK_API = `http://127.0.0.1:${port}/api`;
  },
  run: ctx => slackSettingsShots(ctx),
};

async function slackSettingsShots({ shoot, call, home, out }) {
  const { DESKTOP, PHONE, fail, openSettingsAt } = kit;
  const { fakeSlack, dmEvent, FAKE_DEVELOPER } = await import("../../tests/support/fake-slack.ts");
  const fake = await fakeSlack({ port });
  const results = [];
  const visible = l => l.filter({ visible: true }).first();
  const overflow = page => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const leaks = page => page.evaluate(([a, b]) => document.body.innerText.includes(a) || document.body.innerText.includes(b), [fake.appToken, fake.botToken]);
  const open = async (page, vp, waitFor) => {
    await openSettingsAt(page, "agents", vp);
    const head = visible(page.getByText("Slack", { exact: true }));
    await head.waitFor({ timeout: 60_000 });
    await head.evaluate(el => el.scrollIntoView({ block: "start" }));
    if (waitFor) await visible(page.getByText(waitFor, { exact: false })).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(600);
  };
  const state = async (name, waitFor) => {
    for (const [device, vp, themes] of [["1440", DESKTOP, ["light", "dark"]], ["phone", PHONE, ["dark"]]]) for (const theme of themes) {
      const shot = `slack-settings-${name}-${device}-${theme}`;
      await shoot(shot, vp, theme, async page => {
        await open(page, vp, waitFor);
        results.push({ shot, ok: !(await overflow(page)) && !(await leaks(page)) });
      }, { noWide: true });
    }
  };
  const until = async (check, label) => {
    const end = Date.now() + 60_000;
    while (!(await check())) { if (Date.now() > end) fail(`slack-settings: timed out waiting for ${label}`); await new Promise(r => setTimeout(r, 200)); }
  };
  const status = () => call("follow.slack-status", {});
  try {
    await state("off", "Slack line");
    if (fake.calls.length) fail("slack-settings: a Slack call while off");
    await call("follow.set-feature", { id: "slack", on: true });
    await state("setup", "App manifest");
    // Connected: both tokens as request_secrets writes them, then the one member; one stranger's DM is ignored.
    const dir = join(home, "secrets", "acme-slack"); await fs.mkdir(dir, { recursive: true });
    const appFile = join(dir, "SLACK_APP_TOKEN"), botFile = join(dir, "SLACK_BOT_TOKEN");
    await fs.writeFile(appFile, fake.appToken, { mode: 0o600 }); await fs.writeFile(botFile, fake.botToken, { mode: 0o600 });
    // Nothing reaches the real Slack: the fake must have been the one asked (it checks every call's token).
    const connecting = call("follow.slack-act", { action: "connect", app_token_file: appFile, bot_token_file: botFile, user: FAKE_DEVELOPER });
    await connecting.catch(error => fail(`slack-settings: connect failed (${String(error?.message ?? error).slice(0, 200)}); the fake saw ${fake.calls.map(c => c.method).join(", ") || "nothing"}`));
    if (!fake.calls.some(c => c.method === "auth.test")) fail("slack-settings: the daemon didn't call the fake Slack");
    await until(async () => (await status()).transport.state === "connected" && (await status()).app, "connected");
    fake.push("events_api", dmEvent("hello from someone else", { user: "U0STRANGER9" }));
    await until(async () => (await status()).dropped === 1, "the stranger counted");
    await state("connected", "Open this DM");
    // Reconnecting: Slack asks for a refresh and the next open fails.
    fake.fail("apps.connections.open", { error: "ratelimited" }, 1000);
    fake.disconnect("refresh_requested");
    await until(async () => (await status()).transport.state === "backoff", "backoff");
    await state("backoff", "Reconnecting");
    // Tokens refused: revoked in Slack (the backoff's queued failures cleared first, so Slack's answer is invalid_auth).
    fake.fail("apps.connections.open", { error: "ratelimited" }, 0);
    fake.revoke();
    fake.disconnect("refresh_requested");
    await until(async () => (await status()).transport.state === "unauthorized", "unauthorized");
    await state("unauthorized", "Slack refused the tokens");
  } finally {
    await fake.close();
    await fs.writeFile(join(out, "slack-settings.json"), JSON.stringify(results, null, 2));
  }
  const bad = results.filter(r => !r.ok);
  if (bad.length) fail(`slack-settings: overflow or a token on the page in ${bad.map(r => r.shot).join(", ")}`);
}
