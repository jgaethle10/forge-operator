# Academy readiness observation

Run from the reviewed Forge checkout on NextGen:

```sh
node systemia/evercraft-home/academy-readiness.mjs local
```

This read-only command checks the existing Home 4310, Raven 4321 and inference gateway 4322 loopback surfaces. It sends no credentials or prompts, starts no service, and does not modify configuration. A Home release reference is observed, not proven identical to the executing code by this check.

The existing Home owned-edge canary also runs the public mode and embeds the observation in its existing receipt. No additional schedule is created. A disabled route is a useful observation, not a failure of unrelated Home features. No participant credentials are used.

Neither mode can establish physical allocation, resource isolation, authenticated participant access, live model output or production readiness. These remain explicit blockers even when all health observations succeed. A missing local Home listener does not prove public Home is unavailable; the public route and owned inference may reside on different nodes.
