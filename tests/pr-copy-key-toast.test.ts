// ⌘⇧C says what it copied (2026-12-21, the developer: "when using cmd+shift+c to copy a url, do a nice toast to
// notify"). The key copied quietly with a PR open (only the button's Copied state, out of sight while the eyes are on
// the list) and said a bare "Link copied" on a cursor row. Now both say which link and which PR, as a success toast;
// a failed copy says so as an error. A click on the button stays quiet: its Copied state is under the pointer.
// Invented data only (acme/app, gitlab.example.com).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { english } from "../shared/i18n";
import { copiedKeyText } from "../shared/pr-menu";
import { copyLinks, prRef } from "../shared/forge";
import { pr } from "./support/inbox-pr";

import "./support/render";
const { copyPrLink } = await import("../client/row-actions");
const toasts = await import("../client/toast-store");
// The native stand-in's clipboard (tests/support/native/plugin-ui.mjs): copyText pushes onto `copied`.
const { copied } = await import("@getpaseo/plugin/client/ui" as string) as { copied: string[] };

const said = (p: ReturnType<typeof pr>) => english(copiedKeyText(!!copyLinks(p).github), { ref: prRef(`${p.repo}#${p.number}`) });

test("copy-key-toast: the words name the link the key copied and its PR, in the forge's own ref", () => {
  assert.equal(said(pr({ number: 42, repo: "acme/app", graphite: true })), "Graphite link to #42 copied");
  assert.equal(said(pr({ number: 41, repo: "acme/app" })), "Link to #41 copied");
  assert.equal(said(pr({ number: 43, repo: "gitlab.example.com/acme/app", url: "https://gitlab.example.com/acme/app/-/merge_requests/43", graphite: true })),
    "Link to !43 copied", "GitLab never ships through Graphite, and its ref is !43");
});

async function withHost(run: () => Promise<void>) {
  toasts.hosts.push(91);
  try { await run(); } finally {
    toasts.hosts.splice(toasts.hosts.indexOf(91), 1);
    for (const x of toasts.toastsNow()) toasts.dismissToast(x.id);
  }
}

test("copy-key-toast: a copy with the key's words shows them as a success toast; a failed one an error", async () => {
  copied.length = 0;
  await withHost(async () => {
    const ok = await copyPrLink("https://app.graphite.com/github/pr/acme/app/42", english, { said: "Graphite link to #42 copied" });
    assert.equal(ok, true);
    assert.deepEqual(copied, ["https://app.graphite.com/github/pr/acme/app/42"]);
    assert.deepEqual(toasts.toastsNow().map(x => [x.tone, x.message]), [["success", "Graphite link to #42 copied"]]);
  });
  // A clipboard that refuses (the stand-in's push throws once).
  const push = copied.push;
  copied.push = () => { throw new Error("denied"); };
  await withHost(async () => {
    const ok = await copyPrLink("https://github.com/acme/app/pull/41", english, { said: "Link to #41 copied" });
    assert.equal(ok, false);
    const t = toasts.toastsNow();
    assert.equal(t.length, 1);
    assert.equal(t[0]!.tone, "error");
    assert.match(t[0]!.message, /^Couldn't copy the link/);
  }).finally(() => { copied.push = push; });
});

test("copy-key-toast: the key says it on both paths and keeps the button's pulse; a click stays quiet", async () => {
  const src = await readFile("client/prs.tsx", "utf8");
  // With a PR open the key still presses the pane's own button (its Copied state), which now toasts the key's words.
  assert.match(src, /if \(open\) \{ if \(!e\.repeat\) setCopyPulse\(n => n \+ 1\); return true; \}/, "the pulse stays");
  const button = src.slice(src.indexOf("function CopyLinkButton("), src.indexOf("function PaneCopyLink("));
  assert.match(button, /copyPrLink\(url, tr, \{ quiet: true \}\)/, "a click: the button's Copied state, no toast");
  assert.match(button, /copyPrLink\(url, tr, \{ said \}\)/, "a pulse (the key): the key's words as a toast");
  const pane = src.slice(src.indexOf("function PaneCopyLink("), src.indexOf("function LinkedPane("));
  assert.match(pane, /copiedKeyText\(!!links\.github\)/, "the pane's words follow the link it copies");
  // No pane: the cursor's row, with the same words.
  assert.match(src, /void copyPrLink\(target\.url, tr, \{ said: tr\(copiedKeyText\(!!target\.github\), \{ ref: prRef\(key\) \}\) \}\);/);
});
