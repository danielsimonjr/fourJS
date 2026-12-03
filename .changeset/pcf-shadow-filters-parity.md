---
"@fourjs/materials": minor
---

Add the r187 disk shadow filters as native shader-graph helpers:
`shaderPcfShadowFilter` (r187 `PCFShadowFilter`) and `shaderPointShadowFilter`
(r187 `PointShadowFilter`). Both sum five Vogel-disk taps rotated per fragment
by interleaved gradient noise; the point filter displaces the taps in the
tangent frame around the light-to-fragment direction and recomputes each tap's
reference depth with the cube face's largest-absolute-component divide. Both
GPU backends match the r187 filters texel for texel in the new disk-filter
fixture, against an independent CPU oracle.
