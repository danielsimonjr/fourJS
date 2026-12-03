---
"@fourjs/render": minor
---

Add `shaderShadowNode`, the native mirror of r187's `shadow(light, shadow)` and
`pointShadow(light, shadow)` shadow-node constructors (light first): the bound
light's shadow-visibility node for a surface graph, evaluated from the engine's
own shadow map, with the fragment's world position as the default lookup
(r187's `shadowPositionWorld` assignment in `ShadowBaseNode.setupShadowPosition`)
and an optional explicit position operand mirroring r187's
`receivedShadowPositionNode` displaced lookup. Both GPU backends match r187's
named constructors texel for texel in the new shadow-node fixture against an
independent CPU oracle of the compare and point-depth semantics, and the host
package checks pin the constructors' argument order, stored records and class
relationships through the named `three/tsl` imports.
