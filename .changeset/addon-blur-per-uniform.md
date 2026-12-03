---
"@fourjs/render": patch
---

Compare the blur-family shader add-ons per uniform against r187 on WebGL2 and WebGPU: `HorizontalBlurShader` (`h`), `VerticalBlurShader` (`v`), `HorizontalTiltShiftShader` (`h`, `r`), `VerticalTiltShiftShader` (`v`, `r`) and `ConvolutionShader` (`cKernel`, `uImageIncrement`). Each uniform is drawn at two values over one known input against a renderer-free CPU oracle; axis-only rows over flat images and a single-tap delta kernel pin the tap axis, the focus band and the increment direction. No package behaviour changed: the five modules already matched r187 on every row, so this release only adds the comparisons that prove it.
