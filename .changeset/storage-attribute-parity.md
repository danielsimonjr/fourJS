---
"@fourjs/geometry": minor
"@fourjs/render-webgpu": minor
---

Add StorageBufferAttribute and StorageInstancedBufferAttribute, the native counterparts of the classes three/tsl exports from src/renderers/common/: count × itemSize elements of a typed-array class (default Float32Array), or a caller's typed array itself as the buffer with itemSize still applied. WebgpuRenderer.createComputeBuffer accepts an attribute option whose packed array sizes and fills the allocation, mirroring r187's renderer-side upload of a storage attribute.
