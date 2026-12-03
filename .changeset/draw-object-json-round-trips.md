---
"fourJS": minor
---

Draw and container Object JSON round-trip comparisons against r187
`ObjectLoader` in both directions, in
`packages/fourjs/tests/three-object-draw-json.test.mjs`. With them the r187
`ObjectLoader` type matrix is closed: every type in `parseObject`'s switch now
has a two-way field comparison.

`writeThreeObject` gains native export for four containers and draw types it
previously threw on:

- `CameraFacingSprite` (and any `Sprite`) exports as `Sprite` with its `center`
  anchor, `layers`, `renderOrder`, shadow flags and transform, plus a
  `SpriteMaterial` record carrying `rotation`, `sizeAttenuation`, tint and
  opacity. A sprite material whose map did not come from an imported record is
  still refused, so the writer never invents a texture.
- `PointCloud` exports as r187's `Points` with a `PointsMaterial` record
  carrying `size`, `sizeAttenuation`, colour, vertex colors and opacity.
- Line draws export the authored geometry they were expanded from, so
  `Line`/`LineLoop`/`LineSegments` sharing one geometry stay one
  `BufferGeometry` object after reload in r187. A partial strip section, whose
  view already holds expanded pairs, exports as `LineSegments` so a reload does
  not expand it twice. A dashed line keeps the authored `LineDashedMaterial`
  record (dash, gap, scale) on its `Line` object, so r187 rebuilds the dashes
  itself instead of drawing baked pairs.
- Per-draw morph pose (`morphTargetInfluences`/`morphTargetDictionary`) is
  written for lines and point clouds, not only surfaces, and the reader now
  attaches the `MorphWeights` component to those draws.

Imported rigs keep the authored Three skeleton UUID through a re-export instead
of minting `skeleton-<mesh id>`, so a reloaded scene reproduces its own
`skeletons` table.
