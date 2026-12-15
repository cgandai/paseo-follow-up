import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// scale-live-waits-for-ready (2026-12-15): PR runs held ~95 % of the 20-runner pool, and every draft push spent a
// ~25-minute scale-live runner too. A draft runs verify only (ci.yml); scale-live runs once the PR is ready for review
// (scale-live.yml), and on every push while it stays ready. The required checks stay verify and scale-live.
const ci = readFileSync(".github/workflows/ci.yml", "utf8");
const live = readFileSync(".github/workflows/scale-live.yml", "utf8");
const prTypes = (yaml: string) => (yaml.match(/pull_request:\n(?:\s*#.*\n)*\s+types: \[([^\]]*)\]/)?.[1] ?? "").split(",").map(t => t.trim());
/** Each job's id with its `name:` and `if:` lines (two-space job ids under `jobs:`). */
const jobs = (yaml: string) => [...(yaml.split(/^jobs:\n/m)[1] ?? "").matchAll(/^  ([\w-]+):\n((?:(?: {4}.*)?\n)*)/gm)]
  .map(([, id, body]) => ({ id, name: body.match(/^ {4}name: (.+)$/m)?.[1] ?? null, cond: body.match(/^ {4}if: (.+)$/m)?.[1] ?? null }));
const REQUIRED = ["verify", "scale-live"];

test("scale-live-waits-for-ready: a draft runs verify only, ready_for_review runs scale-live only", () => {
  assert.deepEqual(prTypes(ci), ["opened", "synchronize", "reopened"], "ready_for_review never re-runs verify");
  assert.ok(!jobs(ci).some(j => j.id === "scale-live" || j.name === "scale-live"), "ci.yml has no scale-live job");
  assert.deepEqual(prTypes(live), ["opened", "synchronize", "reopened", "ready_for_review"], "a push to a ready PR still runs scale-live");
  assert.match(live, /^  push:\n(?:\s*#.*\n)*\s+branches: \[main, "release\/\*\*"\]/m, "main and release pushes still run it");
  const [job] = jobs(live);
  assert.equal(jobs(live).length, 1);
  assert.match(job.cond ?? "", /github\.event_name != 'pull_request' \|\| !github\.event\.pull_request\.draft/, "skipped on drafts only");
  assert.match(live, /^\s+- run: npm run test:scale:live$/m);
});

// A skipped job counts as passing for a required check, so a skipped job must never report under a required name.
test("scale-live-waits-for-ready: nothing skipped ever reports under a required check's name", () => {
  for (const [file, yaml] of [["ci.yml", ci], ["scale-live.yml", live]] as const) {
    for (const j of jobs(yaml)) {
      if (!j.cond) continue;
      // A conditional job's id is what GitHub falls back to when its name can't be evaluated.
      assert.ok(!REQUIRED.includes(j.id), `${file}: conditional job id "${j.id}" is a required check name`);
      if (j.name === null) continue;
      const literal = j.name.match(/^\$\{\{.*\}\}$/) ? null : j.name;
      assert.ok(!REQUIRED.includes(literal ?? ""), `${file}: conditional job "${j.id}" is named ${literal}`);
    }
  }
  const [job] = jobs(live);
  // On a draft (the only time it is skipped) its name is not the required one; otherwise it is.
  assert.equal(job.name, "${{ github.event_name == 'pull_request' && github.event.pull_request.draft && 'scale-live (not on drafts)' || 'scale-live' }}");
});

// The ready-time run must not cancel a verify still running on the same head: its concurrency group is its own.
test("scale-live-waits-for-ready: scale-live's concurrency group never holds verify", () => {
  const group = (yaml: string) => yaml.match(/^concurrency:\n\s+group: (.+)$/m)?.[1] ?? "";
  assert.match(group(ci), /^\$\{\{ github\.workflow \}\}-/, "ci.yml's group starts with its own workflow name");
  assert.match(group(live), /^\$\{\{ github\.workflow \}\}-/, "scale-live.yml's group starts with its own workflow name");
  assert.notEqual(ci.match(/^name: (.+)$/m)?.[1], live.match(/^name: (.+)$/m)?.[1], "different workflow names, so different groups");
  assert.match(live, /^permissions:\n  contents: read$/m, "read-only token");
});
