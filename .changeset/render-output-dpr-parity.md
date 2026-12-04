---
"@fourjs/render": patch
---

Compare `shaderRenderOutput` with r187's `renderOutput` factory and `RenderOutputNode` class at pixel ratios 2 and 1 on WebGL2 and WebGPU, against two authored HDR swatches and a renderer-free Reinhard-then-sRGB curve. No package behaviour changed: the helper already matched r187 on every row, so this release only adds the comparisons that prove it — including the pixel-ratio-2 row that #1424 had to skip because the old fixture loaded a second copy of three's node core.
