---
"fourJS": minor
---

Add 12 native-backed Three.js r187 compatibility add-on routes for lighting (`LightProbeGrid`, `LightProbeGridWebGL`, `LightProbeGridUtils`, `LightProbeGridHelper`, `LightProbeGridHelperWebGL`, `SunLight`, `SunLightShadow`, `RectAreaLightUniformsLib`, `RectAreaLightTexturesLib`), Rapier physics (`RapierPhysics`, `RapierHelper`), and DOM interaction (`InteractionManager`).

`RectAreaLightUniformsLib.init()` and `RectAreaLightTexturesLib.init()` succeed but create nothing, because fourJS area lights need no LTC table. Each `RectAreaLightTexturesLib.LTC_*` texture throws an error when it is read.

`RapierPhysics` uses the exact triangles of a plain `BufferGeometry`. It also supports box, sphere, icosahedron, cylinder, capsule and cone geometries. For any other geometry type it logs an error and adds no body.
