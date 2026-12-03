---
"@fourjs/materials": minor
---

Add `shaderTslFn` (the r187 `Fn` factory) and `shaderTime` (the r187 `time`
uniform) to the native shader graph surface. `Fn` defers the body until the call
is materialized into the graph and refuses a declaration nobody invoked, the
way r187's `FnNode.generate` does; `time` reads a `shaderTime` float uniform
the host writes from `ShaderFrameClock.time` once per animation frame.
