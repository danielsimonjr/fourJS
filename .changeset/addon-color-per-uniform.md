---
"@fourjs/render": patch
---

Compare the colour-family shader add-ons per uniform against r187 on WebGL2 and WebGPU: `BrightnessContrastShader` (`brightness`, `contrast`), `HueSaturationShader` (`hue`, `saturation`), `ColorCorrectionShader` (`powRGB`, `mulRGB`, `addRGB`), `ColorifyShader` (`color`) and `ExposureShader` (`exposure`). Each uniform is drawn at two or three values over one known input against a renderer-free CPU oracle, and four of the five modules agree with r187 bit-for-bit. `HueSaturationShader` is the one exception: fourJS bakes its rotation weights on the CPU while r187 evaluates `sin`/`cos` on the GPU, so those rows carry the measured GPU trig error as an explicit term. No package behaviour changed — the five modules already matched r187 — so this release only adds the comparisons that prove it.
