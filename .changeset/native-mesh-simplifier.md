---
"@fourjs/geometry": patch
"fourJS": patch
---

Run `simplifyGeometryByVertexCount` without WebAssembly. The edge collapse is now TypeScript, ported from meshoptimizer 1.3, and returns the same meshes. `@fourjs/geometry` no longer depends on `meshoptimizer`. Applications that pass `MeshoptDecoder` to `createGltfLoader` install the package themselves, as before.
