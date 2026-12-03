---
"@fourjs/render-webgl": minor
"@fourjs/render-webgpu": minor
---

Shadow receivers apply `light.shadow.bias` as three.js r187's raw depth addend on the receiver's reference depth, in the shadow map's own windowed `[0, 1]` depth space, on both backends and every receiver branch (single map, atlas cascade, extra sun, spot and point tiles). Previously the bias was subtracted from the receiver and, on the perspective spot and point atlas paths, scaled by `far − near` first, so the same value produced different shadow edges than r187. A positive bias now darkens; scenes tuned under the old reading should negate previously positive biases and divide old view-space offsets by `far − near` — see the migration note in `docs/guides/three-light-functions.md`.
