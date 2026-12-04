---
"@fourjs/assets": minor
---

Tag every `MtlTexture` with the colour space r187 `MTLLoader` assigns it:
`"srgb"` for the diffuse and emissive maps and `"linear"` for every other
slot, matching r187 `setMapForType`. The new `packages/assets/tests/mtl-r187.test.mjs`
parses one `.mtl` string with the r187 add-on `MTLLoader` and with
`createMtlLoader()`, comparing r187's raw `materialsInfo` and its created
`MeshPhongMaterial` for diffuse, specular, `Ns`/`shininess` and map
scale/offset/colour space (#1408a, Part of #1408).
