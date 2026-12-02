---
"@fourjs/materials": minor
---

Add the r187 shadow filter functions as native shader-graph helpers:
`shaderBasicShadowFilter` (r187 `BasicShadowFilter`), `shaderBasicPointShadowFilter`
(r187 `BasicPointShadowFilter`) and `shaderVSMShadowFilter` (r187
`VSMShadowFilter`). Each applies the shadow map's depth-compare predicate — or,
for the variance filter, the two-moment Chebyshev bound with the light-bleed
remap — inside an authored graph, with an optional array-texture layer and a
reversed-depth compare direction. Both GPU backends match the r187 filters
texel for texel in the new shadow-filter fixture.
