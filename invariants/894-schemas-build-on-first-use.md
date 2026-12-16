894. **Every schema builds on first use** (`schemas-build-on-first-use`): no module in `shared/` or `client/` builds a
   zod schema when it loads. Every top-level schema is `lazySchema(() => ...)` (`shared/lazy-schema.ts`), a stand-in
   that builds its schema on first use and forwards every read, so `.shape`, `.extend()`, `.omit()`,
   discriminated-union options, `instanceof` and parsing behave as on the schema itself; only identity differs. A
   constant that a schema would compute at load (a default from `parse({})`, a list of keys, the built-in New actions)
   is written out, and a test checks it still matches what the schema gives. 2026-12-16: on the phone, Paseo evaluates
   the client bundle from source with Hermes, which has no JIT; profiling the bundle's start on Hermes showed building
   every schema at load, and compiling the top-level code that built them, as most of the module body's run. The ask:
   find what dominates the module body on Hermes and defer it. Guarded by `tests/client-schemas-lazy.test.ts`
   (importing every shared module builds none; no top-level `const x = z.` in `shared/` or `client/`; a stand-in
   behaves as its schema; the written-out constants match) and `tests/fleet-schemas-lazy.test.ts` (invariant 870).
