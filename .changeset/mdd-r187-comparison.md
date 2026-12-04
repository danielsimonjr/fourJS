---
"@fourjs/assets": patch
---

Compare the MDD point cache with the r187 add-on `MDDLoader`: the new
`packages/assets/tests/mdd-r187.test.mjs` encodes big-endian caches and
matches `parseMdd`/`createMddLoader` against `MDDLoader.parse` on clip
duration, morph-target count, point count, stored per-frame positions, and
positions sampled through r187's own `AnimationMixer`. `MddAsset.sample`
is the float64 lerp of the two bracketing frames (r187 CPU
`PropertyMixer` / `Mesh.getVertexPosition`); a helper `Float32Array`
store is compared with a documented ~1.2e-7 relative tolerance
(#1408b, Part of #1408).
