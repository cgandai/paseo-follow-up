1562. **An RPC's client ends with it** (`an-rpc-s-client-ends-with-it`). Paseo 0.23 closes the Paseo client of an RPC when its
   handler returns, or after 30 seconds, and Follow-up works on after a reply (a start from New, the Assistant, a job, a
   chat row). So an RPC's handler gets the plugin's own client there, `server.paseo`, in one place (`wholeServer`,
   server/whole-paseo.ts); before 0.23 it keeps the client it was given, which stays open. Who called stays. A failed try to
   bring the Assistant back stops showing once it is seen running.
   Guarded by `tests/rpc-client-ends.test.ts` and `tests/overseer.test.ts`.
