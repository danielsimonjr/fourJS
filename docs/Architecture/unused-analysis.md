<!-- repo-map:no-verification -->
<!-- GENERATED FILE -- do not edit by hand.
     Regenerate with `bun run graph`. -->

# Unused Files and Exports Analysis

**Generated**: 2026-12-24

## Summary

- **Potentially unused files**: 0
- **Dormant files** (runtime code on disk, unreachable from any entry/build root): 3
  - **Orphaned (reachable from nothing — delete/wire candidates)**: 0
  - **Test-only (exercised by a test, ships nothing)**: 3
- **Potentially unused exports**: 79
  - **Unreferenced anywhere (deletion candidates)**: 6
  - **Referenced in-module (type contracts / helpers backing live exports)**: 73

## Dormant Files — Orphaned (delete/wire candidates)

Runtime source files reachable from NO root and NO test. Each is either dead code
to delete, or a root the tool cannot see (a new build/worker entry, a
`new URL()`-loaded script, or a side-effect-only module) — in which case wire it
or seed it. Verify before deleting.

_None._

## Dormant Files — Test-only (ships nothing, but exercised)

Not reachable from any package entry point, but imported by a test — deliberately
kept, standalone-tested code (e.g. legacy signal kernels) or a helper a test drives
directly. Not dead; not shipped. No action needed.

### `packages/diagnostics` (1)

- `packages/diagnostics/src/dev-warnings.ts`

### `packages/text` (2)

- `packages/text/src/nsm-code-point.ts`
- `packages/text/src/shaping.ts`

## Potentially Unused Files

These files are not imported by any other file in the codebase:

## Unreferenced Anywhere (deletion candidates)

Not imported by any other file AND not referenced within their own module — the true dead-code candidates. Verify each isn't consumed by a mechanism the
parser can't see (dynamic access, docs examples, published-API contract) before deleting.

### `packages/text/src/bidi/char-types.ts`

- `getBidiCharType` (function)
- `STRONG_TYPES` (constant)
- `NEUTRAL_ISOLATE_TYPES` (constant)
- `TRAILING_TYPES` (constant)

### `packages/render-webgl/src/gl-program.ts`

- `JOINTS1_ATTRIBUTE_LOCATION` (constant)
- `WEIGHTS1_ATTRIBUTE_LOCATION` (constant)

## Referenced In-Module (type contracts / helpers backing live exports)

Not imported cross-file, but referenced within their own module — they type or
support exports that ARE used, so they cannot be deleted in isolation. Mostly
interfaces typing live guards and per-package API completeness, not rot.

### `packages/materials/src/shader-js.ts`

- `SHADER_JS_LANGUAGE` (constant) — 2 in-file refs

### `packages/materials/src/shader-code-wrappers.ts`

- `ShaderTslFnCall` (type) — 2 in-file refs

### `packages/materials/src/shader-tsl-fn-call.ts`

- `ShaderTslFnHost` (interface) — 2 in-file refs
- `ShaderTslFnResolved` (interface) — 3 in-file refs

### `packages/materials/src/shader-tangent-frame.ts`

- `shaderTangentViewFrame` (function) — 2 in-file refs

### `packages/text/src/sfnt/charstring.ts`

- `CharstringContext` (interface) — 3 in-file refs

### `packages/text/src/bidi/char-types.ts`

- `TYPES` (constant) — 48 in-file refs
- `ISOLATE_INIT_TYPES` (constant) — 1 in-file ref
- `BN_LIKE_TYPES` (constant) — 1 in-file ref

### `packages/assets/src/rhino-light.ts`

- `RhinoLightRecord` (interface) — 1 in-file ref

### `packages/assets/src/rhino-tables.ts`

- `RhinoLayerRecord` (interface) — 3 in-file refs
- `RhinoTables` (interface) — 1 in-file ref
- `RhinoColor` (type) — 9 in-file refs

### `packages/assets/src/rhino-curves.ts`

- `RhinoSegmentVisitor` (type) — 8 in-file refs

### `packages/assets/src/rhino-archive.ts`

- `RhinoChunk` (interface) — 4 in-file refs
- `RhinoVersion` (interface) — 3 in-file refs
- `TCODE_SHORT` (constant) — 3 in-file refs
- `TCODE_CRC` (constant) — 1 in-file ref
- `TCODE_OPENNURBS_CLASS_UUID` (constant) — 1 in-file ref
- `TCODE_OPENNURBS_CLASS_DATA` (constant) — 1 in-file ref
- `TCODE_OPENNURBS_CLASS_USERDATA_HEADER` (constant) — 1 in-file ref
- `TCODE_OPENNURBS_CLASS_END` (constant) — 1 in-file ref

### `packages/assets/src/rhino-subd-level.ts`

- `SubDSavedPoints` (interface) — 1 in-file ref

### `packages/assets/src/vtk-data.ts`

- `VtkCells` (interface) — 1 in-file ref

### `packages/assets/src/rhino-geometry.ts`

- `RhinoGeometryOptions` (interface) — 2 in-file refs

### `packages/assets/src/bounded-raw-codec.ts`

- `RawCodecSpec` (interface) — 1 in-file ref

### `packages/assets/src/legacy-texture-surface.ts`

- `LegacySurface` (interface) — 1 in-file ref

### `packages/physics-soft/src/pbd.ts`

- `PbdTuning` (interface) — 2 in-file refs

### `packages/physics-rapier/src/snapshot-meta.ts`

- `SnapshotTableRules` (interface) — 1 in-file ref
- `RestoredSolverWorld` (interface) — 2 in-file refs
- `SnapshotTables` (interface) — 2 in-file refs

### `packages/render-webgl/src/gl-probe-grid-registry.ts`

- `GlProbeGridPipeline` (interface) — 2 in-file refs

### `packages/render-webgl/src/gl-standard.ts`

- `NORMAL_TEXTURE_UNIT` (constant) — 6 in-file refs
- `OCCLUSION_TEXTURE_UNIT` (constant) — 6 in-file refs
- `SPECULAR_TEXTURE_UNIT` (constant) — 9 in-file refs

### `packages/render-webgl/src/gl-program.ts`

- `fogFragment` (function) — 1 in-file ref

### `packages/render-webgl/src/gl-batch.ts`

- `INSTANCE_MODEL_LOCATION` (constant) — 3 in-file refs
- `INSTANCE_NORMAL_LOCATION` (constant) — 3 in-file refs

### `packages/geometry/src/tessellation.ts`

- `MAXIMUM_TRIANGULATION_WORK` (constant) — 1 in-file ref
- `MAXIMUM_STROKE_VERTICES` (constant) — 1 in-file ref

### `packages/geometry/src/fill-work.ts`

- `FillRingsWork` (interface) — 3 in-file refs
- `MAXIMUM_FILL_WORK` (constant) — 1 in-file ref

### `packages/geometry/src/path-boolean.ts`

- `ringsContain` (function) — 2 in-file refs
- `MAXIMUM_BOOLEAN_WORK` (constant) — 1 in-file ref

### `packages/geometry/src/svg-document.ts`

- `parseTransform` (function) — 2 in-file refs

### `packages/geometry/src/geometry.ts`

- `nextGeometryIdentifier` (function) — 1 in-file ref

### `packages/geometry/src/work-limit.ts`

- `MAXIMUM_GROUPED_INDICES` (constant) — 2 in-file refs

### `packages/geometry/src/sculpt-relaxation.ts`

- `SculptFace` (interface) — 2 in-file refs

### `packages/render/src/texture.ts`

- `textureChainBytes` (function) — 1 in-file ref

### `packages/render/src/wood-shader-registration.ts`

- `WoodShaderRegistration` (interface) — 2 in-file refs

### `packages/render-webgpu/src/wgpu-skinning.ts`

- `createJointPaletteTextureBindGroupLayout` (function) — 1 in-file ref
- `JOINT_TEXTURE_BINDING` (constant) — 3 in-file refs
- `JOINT_TEXTURE_INFO_BINDING` (constant) — 3 in-file refs
- `JOINT_TEXTURE_INFO_STRIDE` (constant) — 5 in-file refs

### `packages/render-webgpu/src/wgpu-texture.ts`

- `compressedFeature` (function) — 3 in-file refs

### `packages/render-webgpu/src/wgpu-unlit.ts`

- `morphPositionShaderLocation` (function) — 3 in-file refs
- `morphNormalShaderLocation` (function) — 2 in-file refs

### `packages/render-webgpu/src/wgpu-ies-registry.ts`

- `WgpuIesLighting` (interface) — 4 in-file refs

### `packages/render-webgpu/src/wgpu-pipeline-memo.ts`

- `WgpuPipelineRequest` (interface) — 1 in-file ref
- `MutableWgpuPipelineRequest` (interface) — 1 in-file ref

### `packages/render-webgpu/src/wgpu-compute.ts`

- `StorageAttributeDescriptor` (interface) — 2 in-file refs
- `StorageAttributeUploadLayout` (interface) — 3 in-file refs

### `packages/render-webgpu/src/wgpu-lit.ts`

- `INSTANCE_SHADER_LOCATION_BASE` (constant) — 1 in-file ref
- `INSTANCE_STRIDE_BYTES` (constant) — 1 in-file ref
- `INSTANCE_BUFFER_LAYOUT` (constant) — 1 in-file ref

### `packages/fourjs/src/inspector-texture-display.ts`

- `PreviewImage` (interface) — 3 in-file refs

### `packages/fourjs/src/three-primitive-surface.ts`

- `MAXIMUM_DOCUMENT_PRIMITIVE_VERTICES` (constant) — 1 in-file ref

### `packages/fourjs/src/skyscraper-interior.ts`

- `RoomRandom` (type) — 2 in-file refs

### `packages/fourjs/src/compat/json-resources.ts`

- `JsonLibraries` (type) — 2 in-file refs

### `packages/fourjs/src/visibility-shader.ts`

- `visibilityGeometryShader` (constant) — 2 in-file refs

### `packages/fourjs/src/three-shape.ts`

- `sampleCurve` (function) — 1 in-file ref

### `packages/fourjs/src/scene-serializers.ts`

- `CANVAS_VIEW_NODE_TYPE` (constant) — 2 in-file refs

### `packages/serialization/src/four-binary-writer.ts`

- `assertWellFormedKey` (function) — 1 in-file ref
