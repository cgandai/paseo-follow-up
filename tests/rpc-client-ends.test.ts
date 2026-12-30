// an-rpc-s-client-ends-with-it: Paseo 0.23 gives every RPC a client of its own and closes it when the handler returns, or
// after 30 seconds while it still runs. What an RPC leaves running keeps a client that lasts: the plugin's own.
import test from "node:test";
import assert from "node:assert/strict";
import { wholeServer } from "../server/whole-paseo";

const ENDED = "Caller-scoped context.paseo cannot be used after its handler returned; use the current handler's context.paseo or server.paseo.";
type Api = { agents: { ref(id: string): { refresh(): Promise<unknown>; timeline: { append(row: unknown): Promise<string> } } } };
type Handler = (input: unknown, context: Record<string, unknown> & { paseo: Api }) => unknown;
/** Paseo's API on one connection, named, usable while `open`. */
const api = (name: string, open = () => true): Api => {
  const use = async () => { if (!open()) throw new Error(ENDED); return name; };
  return { agents: { ref: id => ({ refresh: async () => ({ agent: { id, readBy: await use() } }), timeline: { append: use } }) } };
};
const never = (async () => { throw new Error("no need for the worker's connection"); }) as never;
/** A Paseo with `server.paseo` (0.23) or without (before), and one RPC as it runs it. */
function host(paseo?: Api) {
  const handlers = new Map<string, Handler>(), register = (name: string, run: Handler) => { handlers.set(name, run); return () => handlers.delete(name); };
  const server = wholeServer({ on: register, before: register, handle: register, ...(paseo ? { paseo } : {}) }, never);
  const call = async (name: string) => {
    let open = true; // 0.23 closes the call's own client; before, all handlers shared one that stayed open.
    try { return await handlers.get(name)!({}, { paseo: api("the call's", () => open || !paseo), account: { accountId: "alice" }, origin: "app" }); } finally { open = false; }
  };
  return { server, call };
}

test("what an RPC leaves running keeps a client that lasts, and writes chat rows with it", async () => {
  const { server, call } = host(api("the plugin's"));
  let kept!: Api, who: unknown;
  server.handle("follow.x", (_input, context) => { kept = context.paseo; who = [context.account, context.origin]; return "replied"; });
  assert.equal(await call("follow.x"), "replied");
  assert.deepEqual(await kept.agents.ref("a1").refresh(), { agent: { id: "a1", readBy: "the plugin's" } });
  assert.equal(await kept.agents.ref("a1").timeline.append({}), "the plugin's");
  assert.deepEqual(who, [{ accountId: "alice" }, "app"], "who called stays");
});

test("a Paseo without server.paseo, and every hook, keep the client they were given", async () => {
  const old = host(), now = host(api("the plugin's")); const kept: Api[] = [];
  const keep: Handler = (_input, context) => { kept.push(context.paseo); };
  old.server.handle("follow.x", keep); await old.call("follow.x");
  now.server.on("agent.created", keep); now.server.before("agent.session_open", keep);
  assert.equal(await kept[0].agents.ref("a1").timeline.append({}), "the call's");
  await now.call("agent.created"); await now.call("agent.session_open");
  for (const at of [1, 2]) await assert.rejects(kept[at].agents.ref("a1").refresh(), { message: ENDED });
});
