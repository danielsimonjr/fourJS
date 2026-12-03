---
"@fourjs/render": minor
"@fourjs/render-webgl": minor
---

Snapshot a `StandardMaterial` caster's §69 shadow-mask pair onto the render
item (`ShadowCutout`) and consume it in the WebGL2 caster pass: the depth-pass
alpha test is the material's `alphaCutoff`, or r187's fixed 0.5 approximation
of `alphaToCoverage` (which overrides an explicit cutoff, as r187's
`WebGLShadowMap` overrides `material.alphaTest` when copying it onto the shadow
depth material). A caster whose surface alpha sits below the test now writes no
shadow depth, so the receiver texel under the hole stays lit; a caster with no
test still writes the whole silhouette. The new browser fixture compares the
cut-out, above-test, opaque-control and no-test rows against r187's
`WebGLRenderer` and a CPU expectation with bias 0.
