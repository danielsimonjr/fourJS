---
"@fourjs/materials": minor
"@fourjs/render": minor
"@fourjs/render-webgl": minor
"@fourjs/render-webgpu": minor
---

Lit and unlit materials now accept a shadow-only `alphaCutoff` for their base map.
Both GPU backends also project masked sprite quads with their atlas UVs.
`alphaToCoverage` uses the r187 shadow threshold of 0.5. Sprites without
a mask remain excluded from the shadow pass.
