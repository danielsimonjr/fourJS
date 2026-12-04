---
"fourJS": patch
"@fourjs/materials": patch
"@fourjs/render": patch
"@fourjs/render-webgl": patch
"@fourjs/render-webgpu": patch
---

Honour Three texture JSON sampler flags on import and GPU upload: only an explicit r187 `""` colour space sets `colorSpaceJson`, and both renderers apply `premultiplyAlpha` and `mipmapsAutoUpdate`.
