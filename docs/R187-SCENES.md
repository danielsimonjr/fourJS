# Scene and fog parity with Three.js r187

| Pinned module | Native equivalents and verification                                                                                                                                                                                                                                                                                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scene         | `Scene` and `Scene.overrideMaterial` with drawable `allowOverride`. Solid, screen-texture and cube backdrops use native root setters. Cube background intensity, rotation and blur are independent of the environment light's intensity and rotation. Object JSON ingestion and GPU comparisons are in [the environment fixture](../tests/browser/fixtures/three-scene-environment-page.ts). |
| Fog           | `Fog` and `setSceneFog` supply a mutable linear fog with r187's color conversion, default near and far, clone and JSON encoding. [Differential tests](../packages/render/tests/fog-values.test.mjs)                                                                                                                                                                                          |
| FogExp2       | `FogExp2` uses squared exponential attenuation, default density 0.00025, and the same color, clone and JSON contracts. [Differential tests](../packages/render/tests/fog-values.test.mjs)                                                                                                                                                                                                    |

Fog clone resets the application name as in r187. Both native fog values and
structural fog records work with the render-root setters. Three Object JSON
imports retain authored fog names and convert packed colors to linear RGB.

Native scene copies share material and texture assets by design. r187 clones
a scene's override material and texture wrappers. Native scene documents store fog, ambient color, all three background modes, environment lighting, and material overrides. Background and environment rotations preserve authored Euler order and revolutions. Materials and textures resolve from the supplied resource catalogs. [Round-trip and r187 comparisons](../packages/fourjs/tests/scene-render-state.test.mjs)
