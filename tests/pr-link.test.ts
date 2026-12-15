// Invariants 461 (`a-pr-link-previews-its-pr`) and 462 (`a-pr-link-opens-its-page`): what a PR link names and where a
// press on it goes. Invented repositories and numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { browserTarget, fallbackShown, FALLBACK_MS, linkPressGoes, prLinkOf, previewPlace, PREVIEW_W } from "../shared/pr-link";

test("a link names a PR on GitHub, Graphite and GitLab, and nothing else", () => {
  assert.deepEqual(prLinkOf("https://github.com/acme/garden/pull/418"), { key: "acme/garden#418", repo: "acme/garden", number: 418, url: "https://github.com/acme/garden/pull/418" });
  assert.equal(prLinkOf("https://app.graphite.com/github/pr/acme/garden/418")?.key, "acme/garden#418");
  assert.equal(prLinkOf("https://github.com/acme/garden/issues/418"), null);
  assert.equal(prLinkOf("https://example.com/pull/1"), null);
  assert.equal(prLinkOf(null), null);
});

test("a plain press opens the page while the feature is on; modifiers, the middle button and off open the browser", () => {
  assert.equal(linkPressGoes({ button: 0 }, true), "page");
  assert.equal(linkPressGoes(null, true), "page", "a phone's tap");
  for (const p of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { button: 1 }]) assert.equal(linkPressGoes(p, true), "browser");
  assert.equal(linkPressGoes({ button: 0 }, false), "browser");
});

test("the fallback shows after the wait or at once on a failed read, never once loaded", () => {
  assert.equal(fallbackShown({ loaded: false, failed: false, waited: FALLBACK_MS - 1 }), false);
  assert.equal(fallbackShown({ loaded: false, failed: false, waited: FALLBACK_MS }), true);
  assert.equal(fallbackShown({ loaded: false, failed: true, waited: 0 }), true);
  assert.equal(fallbackShown({ loaded: true, failed: true, waited: 99_999 }), false);
});

test("Open on … follows the workspace's workflow, then the link pressed", () => {
  assert.deepEqual(browserTarget({ repo: "acme/garden", number: 4 }, "graphite"), { url: "https://app.graphite.com/github/pr/acme/garden/4", site: "Graphite" });
  assert.equal(browserTarget({ repo: "acme/garden", number: 4, url: "https://app.graphite.com/github/pr/acme/garden/4" }, null).site, "Graphite");
  assert.equal(browserTarget({ repo: "acme/garden", number: 4, url: "https://app.graphite.com/github/pr/acme/garden/4" }, "github").site, "GitHub");
  assert.equal(browserTarget({ repo: "gitlab.example.com/tools/app", number: 4 }, "graphite").site, "GitLab");
});

test("the preview fits the window: under the link, flipped above near the bottom edge, capped to its side's room", () => {

  const view = { width: 1440, height: 900 };
  const under = previewPlace({ left: 300, top: 100, bottom: 118 }, view);
  assert.equal(under.above, false); assert.equal(under.top, 124); assert.equal(under.width, PREVIEW_W); assert.equal(under.left, 300);
  const flip = previewPlace({ left: 1300, top: 820, bottom: 838 }, view);
  assert.equal(flip.above, true); assert.equal(flip.bottom, 900 - 820 + 6); assert.equal(flip.left, 1440 - PREVIEW_W - 8, "held inside the window");
  assert.ok(flip.maxHeight <= 820 - 14);
  const phoneish = previewPlace({ left: 10, top: 400, bottom: 418 }, { width: 390, height: 844 });
  assert.equal(phoneish.width, 374); assert.ok(phoneish.maxHeight <= 844 - 418 - 14);
});
