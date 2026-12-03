---
"@fourjs/render": patch
---

Compare the film-family shader add-ons per uniform against r187 on WebGL2 and WebGPU: `FilmShader` (`time`, `intensity`, `grayscale`), `DotScreenShader` (`tSize`, `center`, `angle`, `scale`), `DigitalGlitch` (`byp`, `amount`, `angle`, `seed`, `seed_x`, `seed_y`, `distortion_x`, `distortion_y`, `col_s`) and `AfterimageShader` (`damp`, `tOld`, `tNew`). Each uniform is drawn at two values over one known input against a renderer-free CPU oracle. No package behaviour changed: the four modules already matched r187 on every row, so this release only adds the comparisons that prove it.
