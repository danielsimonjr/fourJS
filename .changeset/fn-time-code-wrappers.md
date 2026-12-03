---
"@fourjs/materials": minor
---

Add `shaderTslFn` (the r187 `Fn` factory) and `shaderTime` (the r187 `time`
uniform) to the native shader graph surface. `Fn` runs its body once per call
during authoring and inlines the result, refusing a declaration nobody invoked
the way r187's `FnNode.generate` does; `time` reads a `shaderTime` float uniform
the host writes from `ShaderFrameClock.time`.
