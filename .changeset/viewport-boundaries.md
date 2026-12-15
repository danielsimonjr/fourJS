---
"@fourjs/render": minor
"@fourjs/render-webgl": patch
"@fourjs/render-webgpu": patch
"@fourjs/render-canvas": patch
---

Share raster viewport resolution between rendering, capture and picking. Adjacent normalized views meet at the same pixel on odd-sized targets, and a failed pick update invalidates earlier results.
