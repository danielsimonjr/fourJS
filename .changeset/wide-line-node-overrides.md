---
"fourJS": patch
---

Compare wide-line node-material overrides with r187 `Line2NodeMaterial`
(#1403b). A new browser fixture draws a 4-pixel solid segment behind an
orthographic camera on WebGL 2 and WebGPU and compares every texel against a
renderer-free CPU oracle for the un-overridden baseline, `colorNode`,
`colorNode` plus `opacityNode` / `Material.opacity`, graph alpha 0.5, and the
plain `material.color` control that fails the colour row. Round endcaps match
r187's half-disc discard. Solid `wideLineGeometry` now defaults to
`cap: "round"` (a behaviour change); dashed and `pathUvs` strokes stay butt,
matching r187's dashed endcap discard. Multisampled (`alphaToCoverage`) edges
remain unverified (single-sample `rgba16float` target). Ledger delta 0.
