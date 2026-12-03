---
"@fourjs/render": minor
---

Add the r187 lighting-node constructor mirror for explicit lighting contexts:
`lights()` builds a `LightsNode` over an explicit light array, and
`shaderLightingContext()` evaluates it the way r187's `LightingContextNode` and
`LightsNode.setup` do — per-light `PointLightNode` radiance and
`getDistanceAttenuation` falloff over `ShaderLightBindings`-bound lights, the
`ShaderAONode` / `ShaderIrradianceNode` material lightings under the
`ShaderLightingNode` base contract, a `LightingModel`-shaped direct and
indirect pair, and the `LightsNode.setup` backdrop blend with and without an
alpha. `ShaderLightBindings` gains the `color`, `range` and `decay` live
members. Both GPU backends match r187's named constructors texel for texel in
the new lighting-node fixture against an independent CPU oracle, and the host
package checks construct each r187 class through the named `three/tsl` import
and assert its constructor contract against the mirror.
