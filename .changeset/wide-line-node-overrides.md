---
"fourJS": patch
---

Compare wide-line node-material overrides with r187 `Line2NodeMaterial`
(#1403b). A new browser fixture draws a 4-pixel solid segment behind an
orthographic camera on WebGL 2 and WebGPU and compares every texel against a
renderer-free CPU oracle for the un-overridden baseline, `colorNode`,
`colorNode` + `opacityNode` (r187's line material defaults to `NoBlending`,
so the raw alpha lands in the target), and the plain `material.color` control
that fails the colour row. r187's circular screen-space endcaps — a half-disc
of half the line width past each endpoint, which fourJS's butt-ended
`wideLineGeometry` does not draw — are pinned to the texel as the recorded
divergence. A host check pins the deprecated `lineColorNode` alias writing
through to `colorNode` on the pinned three@0.187.0 export. Ledger delta 0.
