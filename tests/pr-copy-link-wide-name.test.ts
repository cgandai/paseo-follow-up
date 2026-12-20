// A wide copy's frame is named once (scripts/shots/pr-copy-link.mjs). shoot.now already adds `-w<width>` during the
// script's wide pass, so a scene passes it the shot's own name; only its box key spells the width. #1035's review
// found the copied frame saved as `...-w2000-w2000` while its box key said `...-w2000`, so the review marks missed it.
import test from "node:test";
import assert from "node:assert/strict";

type Vp = { width: number; height: number };

test("pr-copy-link's wide copied frame carries one -w suffix and matches its box key", async () => {
  const scene = (await import("../scripts/shots/pr-copy-link.mjs")).default;
  let widePass: number | null = null;
  const saved: string[] = [];
  const fakePage = (vp: Vp) => {
    const control = { waitFor: async () => {}, click: async () => {}, boundingBox: async () => ({ x: 10, y: 20, width: 90, height: 30 }) };
    return {
      context: () => ({ grantPermissions: async () => {} }),
      setViewportSize: async () => {}, goto: async () => {}, waitForTimeout: async () => {},
      viewportSize: () => vp,
      getByRole: () => ({ filter: () => ({ first: () => control }) }),
      evaluate: async () => "https://github.com/example/app/pull/2201",
    };
  };
  // Like scripts/screenshots.mjs: a 1440 shot runs again at 2000 wide, and shoot.now appends the pass's width.
  const shoot = Object.assign(async (_name: string, vp: Vp, _theme: string, drive: (p: unknown) => Promise<void>) => {
    await drive(fakePage(vp));
    if (vp.width === 1440) { widePass = 2000; try { await drive(fakePage({ width: 2000, height: 1200 })); } finally { widePass = null; } }
  }, { now: async (name: string) => { saved.push(widePass ? `${name}-w${widePass}` : name); } });
  scene.init({ PHONE: { width: 400, height: 720 }, ORIGIN: "http://127.0.0.1:1/", SERVER_ID: "srv-1", openHome: async () => {} });
  const logged: unknown[][] = [];
  const log = console.log;
  console.log = (...a: unknown[]) => { logged.push(a); };
  try { await scene.run({ shoot }); } finally { console.log = log; }
  const boxes = JSON.parse(String(logged.find(a => a[0] === "pr-copy-link")![1])) as Record<string, unknown>;
  assert.ok(saved.includes("pr-copy-link-copied-1440-light-w2000"), saved.join(", "));
  assert.deepEqual(saved.filter(n => /-w\d+-w\d+/.test(n)), [], "no frame named twice for its width");
  for (const name of saved) assert.ok(name in boxes, `${name} has a box`);
});
