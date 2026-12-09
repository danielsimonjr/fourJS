# @fourjs/core

## 0.2.0

### Minor Changes

- de116a3: Set or replace a worker pool's creation function after construction and preserve active requests when a factory accidentally returns a worker already owned by the pool.
- aa6a32d: Query registrations of a specific callback with listenerCount(type, listener), including duplicate and one-shot registrations.
- 7f2c952: Expose index expansion for connected lines, loops, triangle strips and fans. The glTF loader uses the shared conversion.
- f7565fd: Import and export scanline OpenEXR HDR images with half or float channels, alpha, signed windows and ZIP compression. Assets and rendering now share the core binary16 conversion functions.
- e9e1a6b: Sample native BC1–BC6H, ETC2 RGB and punch-through alpha, signed and unsigned EAC, and ASTC 6×6 textures. Native KTX2 import preserves their integer, signed and HDR storage and authored mip chains.
- 2f7db75: Dispatch transferable requests to a bounded pool of reusable workers.
- 009f724: Sort records and numeric buffers stably by unsigned 32-bit keys, with descending order and reusable scratch storage.

### Patch Changes

- 3d653c1: Add the r187 legacy utility audit: `docs/R187-LEGACY-UTILS.md` maps the core
  `three` route's 16 module-level utility helpers plus the deprecated `Clock` and
  `Source` names to a fourJS export or a documented no-equivalent reason, and
  `packages/core/tests/r187-legacy-utils.test.ts` derives the row set from the
  installed `three@0.187.0` bundle at test time, resolving mapped rows through a
  fourJS export scan and exercising mapped behaviour against r187.

## 0.1.0

### Minor Changes

- Initial public release, published as part of fourJS 0.1.0.
