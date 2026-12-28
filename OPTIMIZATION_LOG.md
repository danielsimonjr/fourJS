# fourJS Optimization Log

Tracked wins on branch `agy/opt-loop` (warm medians on Bun 1.5.0 / AMD Ryzen AI MAX+ 395).

| Date | Operation | Before | After | Speedup | Commit / Notes |
| --- | --- | --- | --- | --- | --- |
| 2026-12-28 | `render-batching` shapes 50k (total prep) | 25.59 ms (45.38 ms prior pass) | 19.54 ms | 1.31x (2.32x vs prior pass) | Single-pass `RenderBatcher.next()`, unrolled quad baking & fast matrix hashing, leaf-renderable `buildRenderList` fast loop |
| 2026-12-28 | `render-batching` shapes 50k (batching pass) | 11.94 ms | 6.42 ms | 1.86x | Single-pass `RenderBatcher.next()` |
| 2026-12-28 | `render-batching` sprites 100k (batching pass) | 22.65 ms | 14.27 ms | 1.59x | Single-pass `RenderBatcher.next()`, pure-translation vertex & FNV hash fast paths |
| 2026-12-28 | `view-culling` 100k × 4 views (derive / cull) | 122.21 ms / 79.69 ms | 80.68 ms / 56.16 ms | 1.51x / 1.42x | `402283db0` — Hoisted frustum planes, pure-translation & diagonal `computeWorldBoundingSphere` fast paths |
| 2026-12-28 | `render-svg` 32×32 static (2,048 tris) | 4.72 ms (3.17 ms prior pass) | 1.73 ms | 2.73x (1.83x vs prior pass) | Indexed vertex projection deduplication, bit-exact sRGB LUT (zero `Math.pow`), hoisted Lambert shading, stable typed-array merge sort |
| 2026-12-28 | `render-svg` 32×32 rotating (2,048 tris) | 3.54 ms (3.17 ms prior pass) | 1.37 ms | 2.59x (2.32x vs prior pass) | `ac8519151` — Same as above + extracted `#collectIndexedTriangles` for fast JIT compilation |
| 2026-12-28 | `serializeScene` + `encodeSceneDocument` 1k | 3.06 ms (2.27 ms prior pass) | 1.53 ms | 2.00x (1.48x vs prior pass) | Single-pass canonical `serializeScene`, `WeakSet` skip of double validation in `encodeSceneDocument`, lazy error-path stack |
| 2026-12-28 | `decodeSceneDocument` + `instantiateScene` 1k | 4.51 ms | 2.47 ms | 1.82x | `8abb0766c` — Lazy error-path stack in `validateSceneDocument`, skip default transform/field writes and extra Set/option allocations in `instantiateScene` |
| 2026-12-28 | `animation-sampling` 5,000 × 4 tracks | 13.46 ms | 5.44 ms | 2.47x | Direct-to-target sampling in `AnimationMixer.#applyPose`, single-write `lerp`/`slerpQuaternions` adapters, unboxed `Float64Array` times & fast linear track dispatch |
| 2026-12-28 | `animation-sampling` 20,000 × 4 tracks | 48.67 ms | 28.10 ms | 1.73x | `98f5f9b7a` — Same as above (marginal track cost down from 562 ns to 241–323 ns) |
| 2026-12-28 | `scene-propagation` `binary-8k` full | 4.30 ms | 0.68 ms | 6.28x | Unrolled affine `Matrix4.multiplyMatrices`, single-call `Transform.resolveFromParent`, leaf-child non-recursive walk |
| 2026-12-28 | `scene-propagation` `tree-11k` full / cached | 1.20 ms / 0.25 ms | 0.45 ms / 0.13 ms | 2.64x / 1.92x | `336070f8d` — Same as above (`tree-111k` sparse/cached 8.30/8.02 ms → 6.83/6.83 ms) |
| 2026-12-28 | `text-layout` `layoutText` 20k / 50k glyphs | 5.05 ms / 12.51 ms | 2.75 ms / 6.52 ms | 1.84x / 1.92x | Direct `layoutPlainUnwrapped` fast path with per-atlas ASCII lookup table, zero intermediate wrap items/closures, in-place quad freeze |
| 2026-12-28 | `text-layout` `Text` rebuild 20k / 50k glyphs | 10.86 ms / 25.81 ms | 3.75 ms / 8.07 ms | 2.90x / 3.20x | Reuse `positions`/`uvs` typed arrays in place when glyph count matches and replace per-glyph `set([...])` array literals with scalar writes |
| 2026-12-28 | `ui-layout` 5,000 widgets cold | 7.39 ms | 3.81 ms | 1.94x | `3ed1d72d0` — Accelerated by `layoutPlainUnwrapped` (text measurement share 6.55 ms → 2.94 ms) |
| 2026-12-28 | `fill-rings` `star 4000` / `star 2000` / `star 1000` | 1,637.06 ms / 689.78 ms / 262.41 ms | 93.27 ms / 46.18 ms / 32.46 ms | **17.55x / 14.94x / 8.08x** | Sorted-minX sweep in `requireSimpleRings` (tessellation), flat typed-array `scanlineTiles` + 3-pass IEEE-754 radix sort + lazy O(1) pin lookup + zero-closure band loop |
| 2026-12-28 | `fill-rings` `concave 4000` / `2000` / `convex 4000` | 32.81 ms / 10.95 ms / 4.14 ms | 17.34 ms / 5.51 ms / 1.94 ms | **1.89x / 1.99x / 2.14x** | `c49e51a12` — Sorted-minX `contoursCrossSweep` + BVH for small rings, zero-alloc `isRingConvex`, single-ring `ringPointKey` bypass |
| 2026-12-28 | `pick-latency` 100k nodes id-pass (total / id−list) | 111.18 ms / 84.38 ms (138.33 ms / 93.52 ms pre-W1) | 63.97 ms / 41.86 ms | **1.74x / 2.02x** (2.16x / 2.23x vs pre-W1) | Object-keyed + MRU `GeometryCache.acquire`, unrolled `uploadMatrix4`, stamped `collectPickCandidatesStamped` (no per-pass `Map.clear`), extracted `#drawItems` plain-surface fast path + cached material state |
| 2026-12-28 | `pick-latency` 50k / 10k nodes id-pass | 47.13 ms / 6.29 ms (61.40 ms / 11.22 ms pre-W1) | 29.93 ms / 3.04 ms | **1.57x / 2.07x** (2.05x / 3.69x vs pre-W1) | `ff3ed0a0e` — Same as above (10k id−list overhead 4.79 ms → 1.43 ms, 3.35x) |
| 2026-12-28 | `mountUI.update` idle (1k / 5k widgets) | 0.2066 ms / 3.5931 ms (1.67 ms prior pass) | 0.0001 ms / 0.0002 ms | **>2,000x / ~18,000x** | Subtree revision & hierarchy version tracking in `UIWidget`/`Panel`/`Node` + `timedWidgets`/`modalWidgets` sets in `mountUI` |
| 2026-12-28 | `mountUI.update` 1-label dirty (5k flat) | 3.3358 ms | 0.6721 ms | **4.96x** | Dirty-branch descent + skip `bindings` sweep when `subtreeHierarchyVersion` is unchanged |
| 2026-12-28 | `ui-layout` 5,000 widgets warm / incremental | 0.5056 ms / 0.5795 ms | 0.0001 ms / 0.1456 ms | **~5,000x / 3.98x** | Subtree layout dirty tracking in `UIWidget.layout`/`measure`/`applyLayout` (tracked built-in prototypes; external subclasses untracked) |
