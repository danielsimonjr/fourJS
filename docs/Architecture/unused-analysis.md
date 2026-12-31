<!-- repo-map:no-verification -->
<!-- GENERATED FILE -- do not edit by hand.
     Regenerate with `bun run graph`. -->

# Unused Files and Exports Analysis

**Generated**: 2026-12-31

## Summary

- **Potentially unused files**: 0
- **Dormant files** (runtime code on disk, unreachable from any entry/build root): 4
  - **Orphaned (reachable from nothing — delete/wire candidates)**: 0
  - **Test-only (exercised by a test, ships nothing)**: 4
- **Potentially unused exports**: 179
  - **Unreferenced anywhere (deletion candidates)**: 8
  - **Referenced in-module (type contracts / helpers backing live exports)**: 171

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

### `packages/geometry` (1)

- `packages/geometry/src/scanline-candidates.ts`

### `packages/text` (2)

- `packages/text/src/nsm-code-point.ts`
- `packages/text/src/shaping.ts`

## Potentially Unused Files

These files are not imported by any other file in the codebase:


## Unreferenced Anywhere (deletion candidates)

Not imported by any other file AND not referenced within their own module — the true dead-code candidates. Verify each isn't consumed by a mechanism the
parser can't see (dynamic access, docs examples, published-API contract) before deleting.

### `packages/render-webgl/src/gl-program.ts`

- `JOINTS1_ATTRIBUTE_LOCATION` (constant)
- `WEIGHTS1_ATTRIBUTE_LOCATION` (constant)

### `packages/assets/src/jxl-vardct-transforms.ts`

- `JxlAcStrategyId` (type)

### `packages/assets/src/jxl-vardct-dequant.ts`

- `JXL_DEFAULT_M_LF` (constant)

### `packages/text/src/bidi/char-types.ts`

- `getBidiCharType` (function)
- `STRONG_TYPES` (constant)
- `NEUTRAL_ISOLATE_TYPES` (constant)
- `TRAILING_TYPES` (constant)


## Referenced In-Module (type contracts / helpers backing live exports)

Not imported cross-file, but referenced within their own module — they type or
support exports that ARE used, so they cannot be deleted in isolation. Mostly
interfaces typing live guards and per-package API completeness, not rot.

### `packages/physics-soft/src/pbd.ts`

- `PbdTuning` (interface) — 2 in-file refs

### `packages/ui/src/editor/language/language-registry-store.ts`

- `selectorMatches` (function) — 1 in-file ref
- `isDefinitionArray` (function) — 1 in-file ref

### `packages/ui/src/editor/interaction/cursor-helpers.ts`

- `shouldMergeSortedSelections` (function) — 1 in-file ref
- `mergeTwoTaggedEntries` (function) — 1 in-file ref
- `TaggedCursorEntry` (interface) — 5 in-file refs

### `packages/ui/src/editor/widgets/widget-managers.ts`

- `FuzzyMatch` (interface) — 1 in-file ref

### `packages/ui/src/editor/code-editor-actions.ts`

- `CodeEditorActionHost` (interface) — 1 in-file ref

### `packages/ui/src/editor/code-editor-dom-bridge.ts`

- `CodeEditorDOMBridgeHost` (interface) — 2 in-file refs
- `CodeEditorWidgetWiringHost` (interface) — 1 in-file ref

### `packages/ui/src/editor/model/text-model-types.ts`

- `escapeRegExp` (function) — 1 in-file ref
- `buildLineStartsLF` (function) — 1 in-file ref
- `lfIndexToPosition` (function) — 2 in-file refs
- `isWordBoundaryChar` (function) — 2 in-file refs
- `matchesWordBoundaries` (function) — 1 in-file ref
- `IndexedValidatedEdit` (interface) — 2 in-file refs

### `packages/ui/src/editor/model/piece-tree-node.ts`

- `createSentinel` (function) — 1 in-file ref
- `isHighSurrogate` (function) — 3 in-file refs
- `computeLineStarts` (function) — 2 in-file refs
- `getLineFeedCnt` (function) — 1 in-file ref
- `charCodeAtOffset` (function) — 2 in-file refs
- `LineStartsResult` (interface) — 1 in-file ref
- `NodePosition` (interface) — 1 in-file ref
- `LineStartNodeResult` (interface) — 1 in-file ref
- `SnapshotEntry` (interface) — 1 in-file ref
- `BuiltPieceTreeChunks` (interface) — 1 in-file ref
- `NodeColor` (type) — 2 in-file refs
- `NODE_BLACK` (constant) — 29 in-file refs
- `NODE_RED` (constant) — 18 in-file refs

### `packages/ui/src/editor/code-editor-session.ts`

- `CodeEditorSessionHost` (interface) — 2 in-file refs

### `packages/ui/src/editor/diff-editor-helpers.ts`

- `createSpacerZoneNode` (function) — 2 in-file refs
- `createInlineDeletedZoneNode` (function) — 1 in-file ref
- `MIN_SPLIT_RATIO` (constant) — 1 in-file ref
- `MAX_SPLIT_RATIO` (constant) — 1 in-file ref

### `packages/ui/src/editor/view/viewport-layout.ts`

- `isModelLineHiddenInIndex` (function) — 1 in-file ref
- `getSafeZoneHeight` (function) — 2 in-file refs

### `packages/serialization/src/four-binary-writer.ts`

- `assertWellFormedKey` (function) — 1 in-file ref

### `packages/input/src/triangle-data.ts`

- `PreparedRay` (interface) — 3 in-file refs

### `packages/geometry/src/fill-work.ts`

- `FillRingsWork` (interface) — 3 in-file refs

### `packages/geometry/src/tessellation.ts`

- `MAXIMUM_STROKE_VERTICES` (constant) — 1 in-file ref

### `packages/geometry/src/sculpt-relaxation.ts`

- `SculptFace` (interface) — 2 in-file refs

### `packages/geometry/src/svg-document.ts`

- `parseTransform` (function) — 2 in-file refs

### `packages/geometry/src/work-limit.ts`

- `MAXIMUM_GROUPED_INDICES` (constant) — 2 in-file refs

### `packages/geometry/src/geometry.ts`

- `nextGeometryIdentifier` (function) — 1 in-file ref

### `packages/geometry/src/path-boolean.ts`

- `ringsContain` (function) — 2 in-file refs
- `MAXIMUM_BOOLEAN_WORK` (constant) — 1 in-file ref

### `packages/render/src/wood-shader-registration.ts`

- `WoodShaderRegistration` (interface) — 2 in-file refs

### `packages/particles/src/emitter.ts`

- `EmitterRampInternals` (interface) — 3 in-file refs

### `packages/particles/src/fields.ts`

- `sampleTurbulenceInto` (function) — 3 in-file refs
- `FIELD_WIND` (constant) — 2 in-file refs
- `FIELD_RADIAL` (constant) — 2 in-file refs
- `FIELD_TURBULENCE` (constant) — 2 in-file refs
- `FIELD_SPRING` (constant) — 2 in-file refs
- `FIELD_VOLUME_SPHERE` (constant) — 2 in-file refs
- `FIELD_VOLUME_BOX` (constant) — 1 in-file ref

### `packages/particles/src/pool.ts`

- `PoolInternals` (interface) — 3 in-file refs

### `packages/math/src/quaternion.ts`

- `setQuaternionFromBasis` (function) — 2 in-file refs

### `packages/physics-rapier/src/snapshot-meta.ts`

- `SnapshotTableRules` (interface) — 1 in-file ref
- `RestoredSolverWorld` (interface) — 2 in-file refs
- `SnapshotTables` (interface) — 2 in-file refs

### `packages/render-webgpu/src/wgpu-compute.ts`

- `StorageAttributeDescriptor` (interface) — 2 in-file refs
- `StorageAttributeUploadLayout` (interface) — 3 in-file refs

### `packages/render-webgpu/src/wgpu-ies-registry.ts`

- `WgpuIesLighting` (interface) — 4 in-file refs

### `packages/render-webgpu/src/wgpu-lit.ts`

- `INSTANCE_SHADER_LOCATION_BASE` (constant) — 1 in-file ref
- `INSTANCE_STRIDE_BYTES` (constant) — 1 in-file ref
- `INSTANCE_BUFFER_LAYOUT` (constant) — 1 in-file ref

### `packages/render-webgpu/src/wgpu-unlit.ts`

- `morphPositionShaderLocation` (function) — 3 in-file refs
- `morphNormalShaderLocation` (function) — 2 in-file refs

### `packages/render-webgpu/src/wgpu-skinning.ts`

- `createJointPaletteTextureBindGroupLayout` (function) — 1 in-file ref
- `JOINT_TEXTURE_BINDING` (constant) — 3 in-file refs
- `JOINT_TEXTURE_INFO_BINDING` (constant) — 3 in-file refs
- `JOINT_TEXTURE_INFO_STRIDE` (constant) — 5 in-file refs

### `packages/render-webgpu/src/wgpu-pipeline-memo.ts`

- `WgpuPipelineRequest` (interface) — 1 in-file ref
- `MutableWgpuPipelineRequest` (interface) — 1 in-file ref

### `packages/render-webgpu/src/wgpu-texture.ts`

- `compressedFeature` (function) — 3 in-file refs

### `packages/render-webgl/src/gl-standard.ts`

- `NORMAL_TEXTURE_UNIT` (constant) — 6 in-file refs
- `OCCLUSION_TEXTURE_UNIT` (constant) — 6 in-file refs
- `SPECULAR_TEXTURE_UNIT` (constant) — 9 in-file refs

### `packages/render-webgl/src/gl-probe-grid-registry.ts`

- `GlProbeGridPipeline` (interface) — 2 in-file refs

### `packages/render-webgl/src/gl-batch.ts`

- `INSTANCE_MODEL_LOCATION` (constant) — 3 in-file refs
- `INSTANCE_NORMAL_LOCATION` (constant) — 3 in-file refs

### `packages/render-webgl/src/gl-program.ts`

- `fogFragment` (function) — 1 in-file ref

### `packages/fourjs/src/compat/addons/curves/nurbs-support.ts`

- `Control` (type) — 4 in-file refs

### `packages/fourjs/src/compat/addons/loaders/splat-geometry.ts`

- `SplatAssetWithHarmonics` (interface) — 1 in-file ref

### `packages/fourjs/src/compat/json-resources.ts`

- `JsonLibraries` (type) — 2 in-file refs

### `packages/fourjs/src/compat/xr-controller.ts`

- `ControllerSpace` (class) — 3 in-file refs
- `HandSpace` (class) — 1 in-file ref

### `packages/fourjs/src/compat/image-utils.ts`

- `imageSurface` (function) — 3 in-file refs

### `packages/fourjs/src/compat/surface-materials.ts`

- `SurfaceParameters` (interface) — 3 in-file refs

### `packages/fourjs/src/scene-serializers.ts`

- `CANVAS_VIEW_NODE_TYPE` (constant) — 2 in-file refs

### `packages/fourjs/src/visibility-shader.ts`

- `visibilityGeometryShader` (constant) — 2 in-file refs

### `packages/fourjs/src/inspector-texture-display.ts`

- `PreviewImage` (interface) — 3 in-file refs

### `packages/fourjs/src/skyscraper-interior.ts`

- `RoomRandom` (type) — 2 in-file refs

### `packages/fourjs/src/three-shape.ts`

- `sampleCurve` (function) — 1 in-file ref

### `packages/fourjs/src/three-primitive-surface.ts`

- `MAXIMUM_DOCUMENT_PRIMITIVE_VERTICES` (constant) — 1 in-file ref

### `packages/assets/src/rhino-light.ts`

- `RhinoLightRecord` (interface) — 1 in-file ref

### `packages/assets/src/jxl-decode.ts`

- `downsamplingBracket` (function) — 1 in-file ref
- `JxlDecodedFrame` (interface) — 4 in-file refs
- `JxlLfFrame` (interface) — 2 in-file refs
- `JxlDisplayedFrame` (interface) — 1 in-file ref

### `packages/assets/src/rhino-tables.ts`

- `RhinoLayerRecord` (interface) — 3 in-file refs
- `RhinoTables` (interface) — 1 in-file ref
- `RhinoColor` (type) — 9 in-file refs

### `packages/assets/src/jxl-ma-tree.ts`

- `FilteredMaTree` (interface) — 1 in-file ref

### `packages/assets/src/jxl-image-header.ts`

- `defaultColorEncoding` (function) — 2 in-file refs
- `readColorEncoding` (function) — 1 in-file ref
- `JxlSize` (interface) — 3 in-file refs
- `JxlAnimationHeader` (interface) — 1 in-file ref
- `JxlToneMapping` (interface) — 3 in-file refs
- `JxlOpsinInverseMatrix` (interface) — 2 in-file refs
- `JxlColorDescription` (interface) — 1 in-file ref
- `JxlExtraChannelType` (type) — 2 in-file refs
- `JxlColorSpace` (type) — 3 in-file refs
- `JxlWhitePoint` (type) — 2 in-file refs
- `JxlPrimaries` (type) — 2 in-file refs
- `JxlRenderingIntent` (type) — 2 in-file refs
- `JxlXy` (type) — 9 in-file refs

### `packages/assets/src/jxl-modular.ts`

- `ModularDecodeOptions` (interface) — 2 in-file refs

### `packages/assets/src/rhino-curves.ts`

- `RhinoSegmentVisitor` (type) — 8 in-file refs

### `packages/assets/src/vtk-data.ts`

- `VtkCells` (interface) — 1 in-file ref

### `packages/assets/src/jxl-vardct-transforms.ts`

- `JxlAcStrategyInfo` (interface) — 1 in-file ref

### `packages/assets/src/jxl-restoration.ts`

- `JXL_DEFAULT_EPF_SHARP_LUT` (constant) — 1 in-file ref
- `JXL_DEFAULT_EPF_QUANT_MUL` (constant) — 1 in-file ref

### `packages/assets/src/jxl-entropy.ts`

- `HybridUintConfig` (interface) — 5 in-file refs
- `AnsAliasTable` (interface) — 4 in-file refs

### `packages/assets/src/bounded-raw-codec.ts`

- `RawCodecSpec` (interface) — 1 in-file ref

### `packages/assets/src/jxl-vardct-decode.ts`

- `JxlHfPass` (interface) — 2 in-file refs
- `JxlHfGlobal` (interface) — 4 in-file refs
- `JxlVardctImage` (interface) — 8 in-file refs

### `packages/assets/src/rhino-geometry.ts`

- `RhinoGeometryOptions` (interface) — 2 in-file refs

### `packages/assets/src/jxl-lf-global.ts`

- `JxlQuantizer` (interface) — 2 in-file refs
- `JxlLfChannelCorrelation` (interface) — 2 in-file refs

### `packages/assets/src/jxl-modular-transforms.ts`

- `MAX_MODULAR_CHANNELS` (constant) — 1 in-file ref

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

### `packages/assets/src/jxl-vardct-dequant.ts`

- `quantMult` (function) — 1 in-file ref
- `quantInterpolate` (function) — 2 in-file refs

### `packages/assets/src/legacy-texture-surface.ts`

- `LegacySurface` (interface) — 1 in-file ref

### `packages/assets/src/jxl-frame-header.ts`

- `JxlRestorationFilter` (interface) — 3 in-file refs
- `JxlRect` (interface) — 3 in-file refs
- `JxlToc` (interface) — 1 in-file ref
- `JxlFrameType` (type) — 2 in-file refs

### `packages/assets/src/jxl-xyb.ts`

- `JxlOpsinInverseParams` (interface) — 1 in-file ref
- `JXL_DEFAULT_INVERSE_OPSIN_MATRIX` (constant) — 1 in-file ref
- `JXL_DEFAULT_OPSIN_BIAS` (constant) — 1 in-file ref

### `packages/assets/src/jxl-bit-reader.ts`

- `U32Dist` (type) — 4 in-file refs

### `packages/assets/src/model-package.ts`

- `maxModelEntries` (constant) — 1 in-file ref

### `packages/assets/src/jxl-features.ts`

- `JxlQuantizedSpline` (interface) — 3 in-file refs
- `JxlSpline` (interface) — 1 in-file ref
- `JxlNoiseOptions` (interface) — 1 in-file ref

### `packages/assets/src/jxl-render.ts`

- `PATCH_ALPHA_WEIGHTED_ADD_ABOVE` (constant) — 6 in-file refs

### `packages/text/src/sfnt/charstring.ts`

- `CharstringContext` (interface) — 3 in-file refs

### `packages/text/src/bidi/char-types.ts`

- `TYPES` (constant) — 48 in-file refs
- `ISOLATE_INIT_TYPES` (constant) — 1 in-file ref
- `BN_LIKE_TYPES` (constant) — 1 in-file ref

### `packages/materials/src/shader-graph.ts`

- `analyzeShaderNodeType` (function) — 2 in-file refs

### `packages/materials/src/shader-tangent-frame.ts`

- `shaderTangentViewFrame` (function) — 2 in-file refs

### `packages/materials/src/shader-code-wrappers.ts`

- `ShaderTslFnCall` (type) — 2 in-file refs

### `packages/materials/src/shader-js.ts`

- `SHADER_JS_LANGUAGE` (constant) — 2 in-file refs

### `packages/materials/src/shader-tsl-fn-call.ts`

- `ShaderTslFnHost` (interface) — 2 in-file refs
- `ShaderTslFnResolved` (interface) — 3 in-file refs

### `packages/animation/src/track.ts`

- `executeMultiTransformFastPlan` (function) — 1 in-file ref
- `MultiTransformFastPlan` (interface) — 2 in-file refs
- `RevocableClaim` (interface) — 1 in-file ref

