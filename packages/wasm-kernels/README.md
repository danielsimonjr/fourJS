# `@fourjs/wasm-kernels`

The fourJS renderers and solvers use these small AssemblyScript modules for WebAssembly SIMD (`v128`) operations. The modules reuse scratch memory across calls.

## Per-domain micro-modules

Import the relevant subpath so bundlers can omit unused kernels.

| Subpath                                   | Micro-module              | Kernels                                                                                 | Raw WASM | Gzip (lvl 9) |
| ----------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------- | -------: | -----------: |
| `@fourjs/wasm-kernels/geometry-skinning`  | `geometry-skinning.wasm`  | `batchVertexSkinningF32` (pos + norm + tan)                                             |  1,215 B |        700 B |
| `@fourjs/wasm-kernels/geometry-transform` | `geometry-transform.wasm` | `batchTransformGeometryF32` (pos + norm + tan)                                          |  1,046 B |        622 B |
| `@fourjs/wasm-kernels/geometry-normals`   | `geometry-normals.wasm`   | `computeVertexNormalsF64Acc` (u16 / u32 / non-indexed)                                  |  1,539 B |        720 B |
| `@fourjs/wasm-kernels/particles`          | `particles.wasm`          | `particleTurbulenceSampleAllF64` (bit-exact §33)                                        |  1,871 B |        837 B |
| `@fourjs/wasm-kernels/physics-soft`       | `physics-soft.wasm`       | `pbdClothStepDirectF64` (zero-copy resident, bit-exact §33), `computeNormalsIndexedF32` |  2,643 B |      1,304 B |
| `@fourjs/wasm-kernels/render`             | `render.wasm`             | `radixSortF64Indexed` (bit-exact), `radixSortFloat32Keys`                               |  1,112 B |        644 B |

The package also exports `@fourjs/wasm-kernels/geometry` and `@fourjs/wasm-kernels`. Each module is under 3 KiB and compiles on first use. Applications can call `init()` to compile asynchronously. When a browser blocks compilation, lacks SIMD support, or cannot grow scratch memory, fourJS uses the JavaScript implementation.

## Build & Test

```bash
bun run --filter @fourjs/wasm-kernels build
bun run --filter @fourjs/wasm-kernels test
```

Workspace name `@fourjs/wasm-kernels`; publishes as `@danielsimonjr/fourjs-wasm-kernels`.
