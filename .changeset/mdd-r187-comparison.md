---
"@fourjs/assets": patch
---

Compare the MDD point cache with the r187 add-on `MDDLoader`: the new
`packages/assets/tests/mdd-r187.test.mjs` encodes a two-frame, one-point
big-endian cache and matches `parseMdd`/`createMddLoader` against
`MDDLoader.parse` on clip duration, morph-target count, point count, the
stored per-frame positions, and the position sampled through r187's own
`AnimationMixer` at t = 0, t = 0.5 and t = 1 (#1408b, Part of #1408).
