// Invariant 472 (`the-brief-shows-its-sources-and-evidence`): today's brief names the sources it was built from, each
// in the state its read ended in; the Assistant's header row says which sources are live now, on one line; and every
// item carries its evidence, opened in one click. Every string and number here is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { buildDailyMessage, type MessageInput } from "../shared/daily-message";
import { briefSources, GITHUB_SOURCE, PASEO_SOURCE, type BriefSource, type Upstream } from "../shared/brief-sources";
import { briefReads, connectInFooter, liveLine, liveState, sourceFace, STRIP, stripFit, stripLabel } from "../shared/source-display";
import { parseSlackSearch } from "../server/ranker";
import type { SinceLine } from "../shared/brief-since";
import type { NobodyNeed } from "../shared/nobody";

const TZ = "UTC";
const NOW = Date.parse("2026-03-03T09:02:00Z");
const base = (patch: Partial<MessageInput> = {}): MessageInput => ({ now: NOW, timeZone: TZ, trigger: "morning", linear: [], merged: [], reviews: [], cleared: { line: null, titles: [] }, needs: [], others: [], nobody: [], meetings: null, asks: [], chatLabel: "Slack", sources: [], readAt: null, ...patch });
const nobody = (key: string): NobodyNeed => ({ key, title: "Webhook retries drop events", url: `https://linear.example/${key}`, due: null, raisedTo: 1, at: "2026-03-03T06:00:00Z", reasons: [] }) as NobodyNeed;
const up = (name: string, patch: Partial<Upstream> = {}): Upstream => ({ name, enabled: true, connected: true, quarantined: false, oauth: false, authenticated: false, action: null, summary: null, tools: 4, host: "mcpproxy", ...patch }) as Upstream;

// ---- the face: one look for a source wherever it is named ----

test("a known product is named by its server, never by a list of instances", () => {
  assert.deepEqual(sourceFace({ id: "mcp:team-slack", label: "Chat", server: "team-slack", recipe: "chat" }).brand, "slack");
  assert.deepEqual(sourceFace({ id: GITHUB_SOURCE, label: "GitHub", server: null, recipe: null }).brand, "github");
  const plain = sourceFace({ id: "mcp:acme-notes", label: "acme-notes", server: "acme-notes", recipe: "doc" });
  assert.equal(plain.brand, null);
  assert.equal(plain.icon, "FileText");
});

// ---- live: the server's own health, beside the brief's on ----

test("a source off in the brief whose server is fine is still live for the Assistant", () => {
  const rows = briefSources({ upstreams: [up("acme-tracker"), up("acme-chat", { connected: false, summary: "connection refused" }), up("acme-cal", { oauth: true, action: "login" })],
    matched: [{ server: "acme-tracker", recipe: "linear", readTools: 3 }, { server: "acme-chat", recipe: "chat", readTools: 2 }, { server: "acme-cal", recipe: "calendar", readTools: 1 }] as never,
    on: { "mcp:acme-tracker": false }, reads: {}, github: { accounts: 1 } });
  const by = (id: string) => rows.find(r => r.id === id)!;
  assert.equal(by("mcp:acme-tracker").health, "off");
  assert.equal(by("mcp:acme-tracker").live, "ok");
  assert.equal(liveState(by("mcp:acme-tracker")), "ok");
  assert.equal(liveState(by("mcp:acme-chat")), "failed");
  assert.equal(liveState(by("mcp:acme-cal")), "sign-in");
  assert.equal(liveState(by(GITHUB_SOURCE)), "ok");
});

test("a server mcpproxy turned off is off for the Assistant too", () => {
  const rows = briefSources({ upstreams: [up("acme-tracker", { enabled: false })], matched: [{ server: "acme-tracker", recipe: "linear", readTools: 3 }] as never, on: {}, reads: {}, github: { accounts: 1 } });
  assert.equal(liveState(rows.find(r => r.id === "mcp:acme-tracker")!), "off");
});

// ---- reads: what today's brief did with each source ----

const row = (id: string, patch: Partial<BriefSource> = {}): BriefSource => ({ id, kind: "recipe", recipe: "chat", label: "Chat", server: id.replace(/^mcp:/, ""), via: "mcpproxy", adds: "Asks", cost: null, on: true, canToggle: true, health: "ok", detail: null, command: null, readAt: "2026-03-03T09:00:00Z", readTools: 2, ...patch });

test("the brief's reads are its sources that are on, each in the state its read ended in; Paseo is never one", () => {
  const reads = briefReads([
    row("mcp:acme-chat"),
    row("mcp:acme-cal", { recipe: "calendar", label: "Calendar", health: "sign-in", detail: "Needs a sign-in." }),
    row("mcp:acme-tracker", { recipe: "linear", label: "Linear", health: "failed", detail: "didn't answer (HTTP 504)" }),
    row("mcp:acme-docs", { recipe: "doc", label: "Docs", on: false, health: "off" }),
    row("mcp:acme-mail", { recipe: "mail", label: "Mail", readAt: null }),
    row(GITHUB_SOURCE, { kind: "builtin", recipe: null, label: "GitHub", server: null }),
    row(PASEO_SOURCE, { kind: "builtin", recipe: null, label: "Paseo", server: null }),
  ]);
  assert.deepEqual(reads.map(r => [r.id, r.state]), [["mcp:acme-chat", "read"], ["mcp:acme-cal", "sign-in"], ["mcp:acme-tracker", "failed"], ["mcp:acme-mail", "skipped"], [GITHUB_SOURCE, "read"]]);
  assert.equal(reads.find(r => r.id === "mcp:acme-tracker")!.detail, "didn't answer (HTTP 504)");
});

test("a read that failed in this build overrides the row's last state", () => {
  const reads = briefReads([row("mcp:acme-chat"), row(GITHUB_SOURCE, { kind: "builtin", recipe: null, label: "GitHub", server: null })], { [GITHUB_SOURCE]: "GitHub didn't answer (HTTP 502)" });
  assert.deepEqual(reads.map(r => r.state), ["read", "failed"]);
  assert.equal(reads[1].detail, "GitHub didn't answer (HTTP 502)");
});

test("a message carries its reads, and an old message without them still reads", () => {
  const reads = briefReads([row("mcp:acme-chat")]);
  assert.deepEqual(buildDailyMessage(base({ reads })).reads, reads);
  assert.equal(buildDailyMessage(base()).reads, undefined);
});

// ---- evidence: every item says what it's based on, one click away ----

const sinceLine = (id: string, url: string | null): SinceLine => ({ id, icon: "ArrowUp", warn: true, head: `${id} raised Low → High`, meta: null, sub: "Export fails", source: id, workspace: null, url });

test("every item that names an outside thing carries it as evidence: its source, its name, its link and when", () => {
  const m = buildDailyMessage(base({
    linear: [sinceLine("ACME-205", "https://linear.example/ACME-205")],
    merged: [{ title: "Retry webhooks", number: 41, repo: "example/api", url: "https://git.example/example/api/pull/41", at: "2026-03-02T17:40:00Z" }],
    reviews: [{ title: "Webhook signing", number: 219, repo: "example/api", url: "https://git.example/example/api/pull/219", author: "Lee" }],
    nobody: [nobody("ACME-431")],
    asks: [{ id: "chat:c1", kind: "chat", title: "Take the retry bug", who: "Dana asked you in DM", quote: "take the retry bug", url: "https://chat.example/c1", source: "https://chat.example/c1", workspace: null, at: "2026-03-03T08:12:00Z" }],
  }));
  const since = m.since.find(l => l.id === "linear:ACME-205")!;
  assert.deepEqual(since.evidence, [{ source: { label: "Linear", recipe: "linear" }, label: "ACME-205", url: "https://linear.example/ACME-205", at: null }]);
  const merged = m.since.find(l => l.id === "merged")!;
  assert.deepEqual(merged.evidence, [{ source: { label: "GitHub", recipe: null }, label: "example/api#41", url: "https://git.example/example/api/pull/41", at: "2026-03-02T17:40:00Z" }]);
  const review = m.tasks.find(t => t.id.startsWith("review:"))!;
  assert.equal(review.evidence![0].label, "example/api#219");
  assert.equal(review.evidence![0].url, "https://git.example/example/api/pull/219");
  const ask = m.actions!.find(a => a.kind === "chat")!;
  assert.deepEqual(ask.evidence, [{ source: { label: "Slack", recipe: "chat" }, label: "Dana in DM", url: "https://chat.example/c1", at: "2026-03-03T08:12:00Z" }]);
  const issue = m.actions!.find(a => a.kind === "issue")!;
  assert.deepEqual(issue.evidence, [{ source: { label: "Linear", recipe: "linear" }, label: "ACME-431", url: "https://linear.example/ACME-431", at: "2026-03-03T06:00:00Z" }]);
});

test("evidence without a link is never drawn as a dead link: a line with nothing to open carries none", () => {
  const m = buildDailyMessage(base({ linear: [sinceLine("ACME-206", null)], cleared: { line: "2 cleared on their own", titles: ["a", "b"] } }));
  assert.deepEqual(m.since.find(l => l.id === "linear:ACME-206")!.evidence, []);
  assert.deepEqual(m.since.find(l => l.id === "cleared")!.evidence, []);
});

test("a chat search result's permalink becomes the ask's link, and leaves its text", () => {
  const text = "1. DM, acme - Dana: can you take the retry bug before Thu? https://acme.slack.example/archives/D01/p1700000000000100 2026-03-03 08:12";
  const [m] = parseSlackSearch(text, null);
  assert.equal(m.url, "https://acme.slack.example/archives/D01/p1700000000000100");
  assert.equal(m.text, "can you take the retry bug before Thu?");
  assert.equal(parseSlackSearch("1. DM, acme - Dana: just text 2026-03-03 08:12", null)[0].url ?? null, null);
});

// ---- the header row: one line, its label, and Connect once ----

test("the header row stays on one line: names while they fit, logos only when they don't, then a count", () => {
  const names = ["Linear", "Slack", "Google Calendar", "GitHub", "Notion", "acme-notes"];
  assert.deepEqual(stripFit({ names, width: 1400, compact: false, label: "The Assistant reads" }), { names: true, shown: 6, label: true });
  assert.deepEqual(stripFit({ names, width: 560, compact: false, label: "The Assistant reads" }), { names: false, shown: 6, label: true });
  // Phones: the label moves to the status line, so the row is marks only and six fit.
  assert.deepEqual(stripFit({ names, width: 358, compact: true, label: null }), { names: false, shown: 6, label: false });
  const ten = stripFit({ names: [...names, "a", "b", "c", "d"], width: 358, compact: true, label: null });
  assert.ok(ten.shown >= 5 && ten.shown < 10, `phone shows ${ten.shown} of 10`);
  // Every width keeps at least one chip and the count.
  assert.deepEqual(stripFit({ names, width: 120, compact: true, label: "Sources" }), { names: false, shown: 1, label: false });
  assert.deepEqual(stripFit({ names: [], width: 400, compact: false, label: "Sources" }), { names: true, shown: 0, label: true });
});

// 2026-12-22 (pane-width at 860): Home's pane gives the row ~200 px; beside "The Assistant reads" one mark, its "+5"
// and Connect didn't fit, so the row (overflow hidden) clipped "+5" in half and hid Connect. The label gives way first.
test("a desktop row too narrow for its label and one mark moves the label to the status line", () => {
  const names = ["Linear", "Slack", "Google Calendar", "GitHub", "Notion", "acme-notes"];
  const fit = stripFit({ names, width: 199, compact: false, label: "The Assistant reads" });
  assert.equal(fit.label, false, "the label leaves the row");
  const { mark, gap, more } = STRIP.desktop;
  const drawn = fit.shown * (mark + gap) + (fit.shown < names.length ? more + gap : 0) + mark;
  assert.ok(fit.shown >= 1 && drawn <= 199, `${fit.shown} marks, the count and Connect draw ${drawn} px of 199`);
  assert.equal(stripFit({ names, width: 470, compact: false, label: "The Assistant reads" }).label, true, "a wider pane keeps it");
});

test("the label says the Assistant only while it is on", () => {
  assert.equal(stripLabel(true), "The Assistant reads");
  assert.equal(stripLabel(false), "Sources");
});

test("Connect shows once: in the header row while it shows, in the brief's footer only without it", () => {
  assert.equal(connectInFooter({ rowShown: true, connected: 0 }), false);
  assert.equal(connectInFooter({ rowShown: false, connected: 0 }), true);
  assert.equal(connectInFooter({ rowShown: false, connected: 3 }), false);
});

test("the status line says what isn't live, once per source", () => {
  assert.deepEqual(liveLine([{ name: "Linear", state: "ok" }, { name: "Slack", state: "ok" }]), { tone: "muted", text: "All 2 live" });
  assert.deepEqual(liveLine([{ name: "Linear", state: "ok" }, { name: "Slack", state: "failed" }, { name: "Google Calendar", state: "sign-in" }]), { tone: "danger", text: "Slack isn't answering · Google Calendar needs a sign-in" });
  assert.deepEqual(liveLine([]), { tone: "muted", text: "Nothing connected" });
});

// 2026-12-22 (#1183's review): at 860 the line read "The Assistant reads · GitHub needs …", the label pushing out the
// one part to act on. The label goes on the line only when the whole line fits; the status is never cut.
test("the status line puts its label in front only when the whole line fits; the status is never cut", async () => {
  const { statusWithLabel } = await import("../shared/source-display");
  assert.equal(statusWithLabel(null, 240), false, "unmeasured: the status alone");
  assert.equal(statusWithLabel(300, undefined), false);
  assert.equal(statusWithLabel(300, 240), true, "room for the whole line: the label too");
  assert.equal(statusWithLabel(200, 240), false, "no room: the label gives way, not the status");
  const { createElement } = await import("react");
  const { act, create, theme } = await import("./support/render");
  const { SourceStrip } = await import("../client/source-strip");
  const row = (id: string, label: string, state: string) => ({ id, face: { name: label, brand: null, icon: "MessageSquare" }, state,
    row: { id, kind: "recipe", recipe: "chat", label, server: id.slice(4), via: "mcpproxy", adds: "Asks", cost: null, on: true, canToggle: true, health: "ok", detail: null, command: null, readAt: null, readTools: 1 } }) as never;
  for (const compact of [false, true]) {
    let r: ReturnType<typeof create> | undefined;
    await act(async () => { r = create(createElement(SourceStrip, { theme, compact, assistantOn: true, live: [row("mcp:acme-gh", "GitHub", "sign-in")], reads: null, selected: null, onSelect: () => {}, onConnect: () => {}, timeZone: "UTC" } as never)); });
    const layout = (id: string, width: number) => act(async () => { r!.root.findAll(n => n.props.testID === id && typeof n.props.onLayout === "function")[0]?.props.onLayout({ nativeEvent: { layout: { width, height: 16 } } }); });
    // A narrow desktop row moves its label to the line; a phone's label is always on the line.
    if (!compact) await layout("follow-up-source-row", 199);
    const status = () => r!.root.findAll(n => n.props.testID === "follow-up-source-status" && typeof n.type !== "string")[0];
    const measure = r!.root.findAll(n => n.props.testID === "follow-up-source-status-measure" && typeof n.type !== "string")[0];
    assert.ok(measure, `${compact ? "phone" : "desktop"}: the whole line is measured off screen`);
    const wholeText = measure.findAll(n => typeof n.props.onLayout === "function" && n.props.children === "The Assistant reads · GitHub needs a sign-in")[0];
    assert.ok(wholeText, "the measured form is the label and the status");
    await act(async () => { wholeText.props.onLayout({ nativeEvent: { layout: { width: 250, height: 16 } } }); });
    await layout("follow-up-source-status-line", 199);
    assert.equal(status().props.children, "GitHub needs a sign-in", `${compact ? "phone" : "desktop"}: a line too narrow keeps the status whole`);
    assert.equal(status().props.numberOfLines, undefined, "it wraps rather than cuts");
    await layout("follow-up-source-status-line", 320);
    assert.equal(status().props.children, "The Assistant reads · GitHub needs a sign-in", `${compact ? "phone" : "desktop"}: room for both draws both`);
  }
});
