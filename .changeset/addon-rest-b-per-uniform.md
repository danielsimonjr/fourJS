---
"@fourjs/render": patch
---

Compare the last remaining screen-space and output shader add-ons per uniform against r187 on WebGL2 and WebGPU (#1409d-b, Part of #1409): `FocusShader`, `FreiChenShader`, `SobelOperatorShader`, `NormalMapShader`, `TriangleBlurShader`, `ACESFilmicToneMappingShader` and `OutputShader` (23 rows, eleven uniforms). Five filters plus `TriangleBlurShader` compare bit-for-bit between the engines; the CPU oracle fits each engine's tap offset from its pixel to pin the triangle kernel because GPU `rand()` is not replayable on the CPU. ACES rows use each engine's own transfer and assert fourJS is the sRGB encode of r187. `OutputShader` documents the `0.41666` versus `1/2.4` literal as `SRGB_EXPONENT_DEVIATION` (below half-float pixel resolution). Seventeen scene-simulation modules keep their merged fixtures. No package behaviour changed — comparisons only.
