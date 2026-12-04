---
"@fourjs/render": patch
---

Rewrite the `createScreenSpaceReflectionPass` kernel as r187 `SSRShader`'s screen-space march: the reflected ray is projected to a screen segment and marched one pixel per step with perspective-correct ray depth, a `max(3 × pixel width, thickness)` hit band, backface and plane-distance breaks, and first hit wins. Adds an optional `maxStep` (default: the source diagonal, like r187's `SSRPass`) and `screenSpaceReflectionSteps()`. The unrolled march is limited by the shader graph node budget, so it covers 17 samples with a normals texture.
