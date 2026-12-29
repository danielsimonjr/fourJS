# `@fourjs/wasm-kernels`

Tree-shakeable, browser-safe AssemblyScript → WebAssembly SIMD (`v128`) micro-modules for fourJS, with automatic pure-JS fallbacks and zero per-call heap allocations.

## Per-domain micro-modules

Each consumer module imports only its own subpath so bundlers tree-shake unused WASM micro-modules to 0 bytes:

| Subpath | Micro-module | Kernels | Raw WASM | Gzip (lvl 9) |
| --- | --- | --- | ---: | ---: |
| `@fourjs/wasm-kernels/geometry-skinning` | `geometry-skinning.wasm` | `batchVertexSkinningF32` (pos + norm + tan) | 1,213 B | 731 B |
| `@fourjs/wasm-kernels/geometry-transform` | `geometry-transform.wasm` | `batchTransformGeometryF32` (pos + norm + tan) | 1,066 B | 642 B |
| `@fourjs/wasm-kernels/geometry-normals` | `geometry-normals.wasm` | `computeVertexNormalsF64Acc` (u16 / u32 / non-indexed) | 1,539 B | 720 B |
| `@fourjs/wasm-kernels/particles` | `particles.wasm` | `particleTurbulenceSampleAllF64` (bit-exact §33) | 1,871 B | 837 B |
| `@fourjs/wasm-kernels/physics-soft` | `physics-soft.wasm` | `pbdClothStepDirectF64` (zero-copy resident, bit-exact §33), `computeNormalsIndexedF32` | 2,643 B | 1,304 B |
| `@fourjs/wasm-kernels/render` | `render.wasm` | `radixSortF64Indexed` (bit-exact), `radixSortFloat32Keys` | 1,112 B | 644 B |

Barrel subpaths `@fourjs/wasm-kernels/geometry` and `@fourjs/wasm-kernels` are also exported. All six micro-modules are strictly under 3 KiB raw, allowing fast synchronous compilation (`new WebAssembly.Module`) even on strict browser main threads while also exposing async `init()` and cleanly catching any `RangeError`, CSP, or unsupported-SIMD error with automatic pure-JS fallback.

## Build & Test

```bash
bun run --filter @fourjs/wasm-kernels build
bun run --filter @fourjs/wasm-kernels test
```

Workspace name `@fourjs/wasm-kernels`; publishes as `@danielsimonjr/fourjs-wasm-kernels`.
