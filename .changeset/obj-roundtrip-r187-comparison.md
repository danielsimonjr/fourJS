---
"fourJS": patch
---

Compare the Wavefront OBJ write-then-read round trip with the r187 add-on `OBJExporter` and `OBJLoader`. The new `packages/fourjs/tests/obj-roundtrip-r187.test.mjs` writes one rotated, non-uniformly scaled, translated triangle with `exportMeshSceneObj` and with r187 `OBJExporter.parse`, then reloads both texts with the native `createObjLoader()` and r187 `OBJLoader.parse`: the vertex count, all three world-space positions and the three transformed normals match on both sides and against an arithmetic oracle that uses no renderer or matrix class, and a re-instantiation through `instantiateObj` re-exports without moving a vertex. Five r187 exporter behaviours are recorded divergences rather than copied: it ignores `geometry.drawRange`, keeps a mirrored mesh's authored winding, writes every point index on one `p` record, omits `usemtl` for an unnamed material, and has no `mtllib` record at all. No package behaviour changed.
