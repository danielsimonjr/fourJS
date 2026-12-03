---
"@fourjs/materials": minor
"@fourjs/render": patch
---

Compare the r187 screen factories (`frontFacing`, `screenCoordinate`, `screenSize`, `screenUV`, `viewport`) against named r187 imports on WebGL2 and WebGPU and add the `shaderFrontFacing`, `shaderScreenCoordinate`, `shaderScreenSize` and `shaderViewport` graph helpers. `writeEffectViewport` reports r187's top-origin viewport y while effect-rect authoring stays bottom-origin.
