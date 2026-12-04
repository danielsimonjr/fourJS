---
"@fourjs/assets": patch
---

Compare the MDD point cache with the r187 add-on `MDDLoader`: the new
`packages/assets/tests/mdd-r187.test.mjs` encodes big-endian caches and
matches `parseMdd`/`createMddLoader` against `MDDLoader.parse` on clip
duration, morph-target count, point count, stored per-frame positions, and
positions sampled through r187's own `AnimationMixer`. `MddAsset.sample`
now accumulates the two contributing frames in float32 like morph-target
blending (#1408b, Part of #1408).
