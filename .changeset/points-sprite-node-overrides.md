---
"@fourjs/materials": minor
---

Package r187's per-node point and sprite material overrides as graph helpers:
`shaderPointSpriteNodeClipPosition` applies `PointsNodeMaterial`'s
`positionNode` and `scaleNode` fields to a sprite-drawn point, and
`shaderSpriteNodeClipPosition` applies `SpriteNodeMaterial`'s fields for an
axis-aligned orthographic view. Both are compared texel by texel against r187
`PointsNodeMaterial` and `SpriteNodeMaterial` on WebGL 2 and WebGPU
(#1403a).
