---
"fourJS": minor
---

Batch, instance, `LOD` and `Bone` Object JSON round-trip comparisons against
r187 `ObjectLoader` in both directions, in
`packages/fourjs/tests/three-object-batch-json.test.mjs`.

`InstancedMesh` keeps its count, every `instanceMatrix` element, every
`instanceColor` triple and whether that table exists at all, one shared geometry
object after reload, and the mesh-level morph weights and dictionary.
`BatchedMesh` now exports: capacity, per-geometry reserved vertex/index spans
and packed draw ranges, per-instance geometry ids, transforms, visibility and
RGBA colours, the sparse instance ids a delete leaves behind, and
`perObjectFrustumCulled`/`sortObjects`, with its three data textures embedded as
image records. `LOD` keeps every level object, distance and hysteresis plus
`autoUpdate`; `Bone` keeps its transform and parent/child chain.

`@fourjs/render`'s `BatchedMesh` gains `geometryIds()` and `getGeometryAt(id)` so
an exporter can read registered shapes without reaching into private state.

Three gaps are documented and asserted rather than skipped: r187 never
serializes `InstancedMesh.morphTexture` (per-instance morph weights) or
`BufferGeometry.drawRange`, and `writeThreeObject` mints its own geometry UUIDs
while still emitting one shared geometry per document.
