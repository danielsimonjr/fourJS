---
"@fourjs/render": minor
"@fourjs/materials": minor
---

Add the r187 `nodes/display` pass constructors as native helpers: `PassNode`
with `COLOR` and `DEPTH` scopes, the `pass`, `depthPass` and `passTexture`
factories, and `toonOutlinePass` / `ToonOutlinePassNode`, which paint an
inverse-hull silhouette behind meshes shaded by `ToonMaterial` or
`createToonShaderMaterial`. `createToonShaderMaterial` materials are now
recognised through `isToonShaderMaterial`.
