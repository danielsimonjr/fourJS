---
"@fourjs/render-webgpu": minor
---

The WebGPU shadow caster pass now consumes the render item's shared
`ShadowCutout` snapshot (#1387a): the depth-pass test is the caster
material's `alphaCutoff`, or r187's fixed 0.5 approximation of
`alphaToCoverage` (which overrides an explicit cutoff, as r187's
`WebGLShadowMap` overrides `material.alphaTest` when copying it onto the
shadow depth material), and the base factor before map alpha is the constant
1 — r187's cloned `MeshDepthMaterial` keeps opacity 1 and never copies the
caster's opacity. A fragment whose map alpha sits below the test writes no
shadow depth, so the receiver texel under the hole stays lit; a caster with
no map still writes its whole silhouette. The old wholesale drop of a caster
whose surface alpha sat under its cutoff is gone — the caster draws and
discards per fragment, matching the WebGL2 caster pass.
