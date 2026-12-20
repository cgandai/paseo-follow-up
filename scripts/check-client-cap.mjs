#!/usr/bin/env node
// Main's client cap on this checkout, as a push to main and the publish judge it (invariant 1031): the compiled client
// against the CLIENT_BUDGET this tree carries. A release runs it on the exact commit it will tag, before it tags or
// pushes (2026-12-20: v2.10.0-beta.0's publish failed on the cap after its tag was pushed, burning the tag).
// Exit 0 within, 1 over, 2 when the cap or the client can't be read.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compiledClient, sizeOf, judgeClientSize, parseCap, CAP_FILE } from "./client-size.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
let capText;
try { capText = readFileSync(join(root, CAP_FILE), "utf8"); }
catch (e) { console.error(`client cap: can't read ${CAP_FILE}: ${e?.code ?? e?.message ?? e}`); process.exit(2); }
const cap = parseCap(capText);
if (!cap) { console.error(`client cap: no CLIENT_BUDGET in ${CAP_FILE}`); process.exit(2); }
let head;
try { head = sizeOf(await compiledClient(root)); }
catch (e) { console.error(`client cap: the client doesn't build: ${String(e?.message ?? e).split("\n")[0]}`); process.exit(2); }
const verdict = judgeClientSize({ head, cap });
console.log(verdict.lines.join("\n"));
process.exit(verdict.ok ? 0 : 1);
