# fourJS Optimization Log

Tracked wins on branch `agy/opt-loop` (warm medians on Bun 1.5.0 / AMD Ryzen AI MAX+ 395).

| Date | Operation | Before | After | Speedup | Commit / Notes |
| --- | --- | --- | --- | --- | --- |
| 2026-12-28 | `render-batching` shapes 50k (total prep) | 25.59 ms (45.38 ms prior pass) | 19.54 ms | 1.31x (2.32x vs prior pass) | Single-pass `RenderBatcher.next()`, unrolled quad baking & fast matrix hashing, leaf-renderable `buildRenderList` fast loop |
| 2026-12-28 | `render-batching` shapes 50k (batching pass) | 11.94 ms | 6.42 ms | 1.86x | Single-pass `RenderBatcher.next()` |
| 2026-12-28 | `render-batching` sprites 100k (batching pass) | 22.65 ms | 14.27 ms | 1.59x | Single-pass `RenderBatcher.next()`, pure-translation vertex & FNV hash fast paths |
| 2026-12-28 | `view-culling` 100k × 4 views (derive / cull) | 122.21 ms / 79.69 ms | 80.68 ms / 56.16 ms | 1.51x / 1.42x | Hoisted frustum planes, pure-translation & diagonal `computeWorldBoundingSphere` fast paths |
