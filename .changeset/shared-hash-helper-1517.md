---
"@fourjs/materials": patch
"@fourjs/render": patch
---

Share one `fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453)` hash helper across render and materials (#1517). `shaderCoordinateRandom` gains an explicit variant — `"modPi"` (default, unchanged `common.glsl.js` `rand()` fold) or `"plain"` (`HalftoneShader`/`DigitalGlitchShader` style) — and the six render passes that inlined the hash (`createTriangleBlurEffect`, `createOpticalBokehPass`, `createScalableObscurancePasses`, `FilmPass`, `createRgbHalftonePasses`, `GlitchPass`) now call it. Generated graphs are node-for-node identical; `hash-chain-pins.test.ts` holds whole-chain float64 pins, `hash-pins.test.ts` is structural only.
