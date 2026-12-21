import { withDaemon, type Daemon } from "./daemon";
import type { WorkspaceRow } from "./directory";

/**
 * A workspace may have no project (Paseo 0.22). Paseo leaves those workspaces and their agents out of every answer to
 * a client that doesn't declare `projectless_workspaces`: lists skip them, and a read of one agent or workspace by id
 * answers "none". Follow-up reads Paseo over two connections, and both must see them
 * (`a-workspace-needs-no-project`):
 * - the worker's own client declares it (`WORKER_CAPABILITIES`, server/daemon.ts);
 * - the API Paseo hands a plugin's handlers (`context.paseo`) can't: Paseo opens that connection itself and doesn't
 *   declare it. So a "none" from it is asked again on the worker's client. Lists have one owner, `DaemonDirectory`
 *   (invariant 501), never this API.
 * Every handler gets its `paseo` through `wholeServer`, so no caller has to know. A host without the feature is never
 * asked twice.
 */
type Refreshed = { refresh(...args: unknown[]): Promise<unknown> };
type Api = { agents: { ref(id: string): Refreshed }; workspaces?: { ref?(id: string): Refreshed } };
type Connect = <T>(work: (client: Daemon) => Promise<T>) => Promise<T>;
type Server = { on(...args: never[]): unknown; before(...args: never[]): unknown; handle(...args: never[]): unknown };
type ProjectlessClient = Daemon & {
  getLastServerInfoMessage?(): { features?: Record<string, unknown> } | null;
  findWorkspace?(id: string): Promise<WorkspaceRow | null>;
};

/** `target` with some members replaced. Its own methods keep running on it. */
function withMembers<T extends object>(target: T, members: Record<string, unknown>): T {
  return new Proxy(target, {
    get(t, key) {
      if (typeof key === "string" && Object.hasOwn(members, key)) return members[key];
      const value = Reflect.get(t, key, t);
      return typeof value === "function" ? value.bind(t) : value;
    },
  });
}

/** Whether the host can have a workspace without a project, as learned on each connection. */
const projectless = new WeakMap<Connect, boolean>();
/**
 * Asks on the worker's connection, only where the host can have a workspace without a project. Throws when Paseo didn't
 * answer: that is not "none" (`workspaceRootOrigin` would read a missing parent as one on another host).
 */
async function asked(connect: Connect, id: string, read: (client: ProjectlessClient) => Promise<unknown>): Promise<unknown> {
  if (projectless.get(connect) === false) return null;
  try {
    return await connect(async client => {
      const has = (client as ProjectlessClient).getLastServerInfoMessage?.()?.features?.projectlessWorkspaces === true;
      projectless.set(connect, has);
      return has ? await read(client as ProjectlessClient) : null;
    });
  } catch (cause) { throw new Error(`Paseo didn't answer for ${id}. Try again.`, { cause }); }
}

const wrapped = new WeakMap<object, object>();
/** The plugin API, with the agents and workspaces it leaves out. One wrapper per API object. */
export function wholePaseo<P extends object>(paseo: P, connect: Connect = withDaemon): P {
  const known = wrapped.get(paseo);
  if (known) return known as P;
  const api = paseo as unknown as Api;
  // A ref never says "none" for an agent or workspace the worker's own connection can see.
  const ref = (id: string, inner: Refreshed, find: (client: ProjectlessClient) => Promise<unknown>) =>
    withMembers(inner, { refresh: async (...args: unknown[]) => await inner.refresh(...args) ?? await asked(connect, id, find) ?? null });
  const members: Record<string, unknown> = {};
  if (api.agents) members.agents = withMembers(api.agents, {
    ref: (id: string) => ref(id, api.agents.ref(id), client => client.fetchAgent(id)),
  });
  if (api.workspaces?.ref) members.workspaces = withMembers(api.workspaces, {
    ref: (id: string) => ref(id, api.workspaces!.ref!(id), async client => await client.findWorkspace?.(id)),
  });
  const whole = withMembers(paseo, members);
  wrapped.set(paseo, whole); wrapped.set(whole, whole);
  return whole;
}

/** A handler's context, its `paseo` whole. */
export const wholeContext = <C>(context: C, connect?: Connect): C => {
  const paseo = (context as { paseo?: object } | null | undefined)?.paseo;
  return paseo ? withMembers(context as C & object, { paseo: wholePaseo(paseo, connect) }) : context;
};

/** The plugin's server context: every handler it registers gets the whole API. */
export function wholeServer<S extends object>(server: S, connect?: Connect): S {
  const host = server as unknown as Record<keyof Server, (name: unknown, handler: (input: unknown, context: unknown) => unknown, ...rest: unknown[]) => unknown>;
  const through = (method: keyof Server) => (name: unknown, handler: (input: unknown, context: unknown) => unknown, ...rest: unknown[]) =>
    host[method](name, (input, context) => handler(input, wholeContext(context, connect)), ...rest);
  return withMembers(server, { on: through("on"), before: through("before"), handle: through("handle") });
}

