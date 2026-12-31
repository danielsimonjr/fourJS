<!-- repo-map:no-verification -->
<!-- GENERATED FILE -- do not edit by hand.
     Regenerate with `repo-tools map`. -->

# Unused Files and Exports Analysis

## Summary

- **Files with no in-repo importer**: 12
- **Dormant files**: 16
  - **Orphaned (reachable from nothing)**: 12
  - **Test-only (only a test reaches them)**: 4
- **Potentially unused exports**: 221
  - **Unreferenced anywhere**: 25
  - **Referenced in their own module**: 196
  - **Not classified**: 0

## Caveats

- A literal relative `import(...)` is a graph edge. A runtime call is a namespace use (`*`), so the exports of that file count as used. A type-position `import(...).Name` counts only `Name`, and `typeof import(...)` counts none. A dynamic import built from a variable or a template, and other runtime loads (e.g. `new Worker(path)`), are still invisible -- a file or export reached ONLY through one of those is reported as no-importer/unreferenced even though it may be live.
- `noImporterFiles` is NOT a deletion-candidate list. A file with zero in-repo importers is expected, not suspicious, for: a standalone script invoked directly (e.g. a smoketest run via `node script.mjs`, never `import`ed by anything), or a build/lint config file loaded by its own tool rather than by source code (e.g. `eslint.config.mjs`, read by eslint itself). Cross-check against package.json scripts / tool configs before treating any entry here as dead.
- Only NAMED exports are analysed (`FileNode.exports` carries named exports only) -- `export default` usage is not checked here.
- The split of exports into `referencedInModule` and `unreferencedAnywhere` is a TEXT-LEVEL heuristic. The analysis counts whole-identifier occurrences in the source of the defining file, minus the declaration site itself. The count is not an AST reference count. The analysis can over-count a name that also appears in a string literal or comment. When the source text cannot be read (no `RepoGraph.root_path`, or the file is missing), the export lands in `unclassifiedExports`. The analysis does not guess a bucket for it.
- `unreferencedAnywhereNotes`'s dynamic-import check (`_dynamic_import_referrers`) only sees `import(...)` calls with a LITERAL string specifier. A dynamic import built from a variable or template literal (e.g. `import(`./cmds/${name}.js`)`, a command-dispatcher pattern) is invisible to it -- 'found none' in a note means no LITERAL match was found, NOT that nothing imports the file.

## Dormant files: orphaned

Source files that no root and no test reaches. Verify each one before you delete it.

- `packages/geometry/benchmarks/ear-filter.mjs`
- `packages/geometry/benchmarks/fill-sweep.mjs`
- `packages/geometry/benchmarks/uv-overlap.mjs`
- `packages/scene/benchmarks/clear-children.mjs`
- `packages/text/src/bidi/embedding-levels.d.ts`
- `packages/wasm-kernels/assembly/geometry-normals.ts`
- `packages/wasm-kernels/assembly/geometry-skinning.ts`
- `packages/wasm-kernels/assembly/geometry-transform.ts`
- `packages/wasm-kernels/assembly/particles.ts`
- `packages/wasm-kernels/assembly/physics-soft.ts`
- `packages/wasm-kernels/assembly/render.ts`
- `packages/wasm-kernels/assembly/scratch.ts`

## Dormant files: test-only

Source files that only a test reaches. They ship nothing, but a test uses them.

- `packages/diagnostics/src/dev-warnings.ts`
- `packages/geometry/src/scanline-candidates.ts`
- `packages/text/src/nsm-code-point.ts`
- `packages/text/src/shaping.ts`

## Files with no in-repo importer

No file of this repository imports these files. Do not use the list as a deletion list.

- `packages/geometry/benchmarks/ear-filter.mjs`
- `packages/geometry/benchmarks/fill-sweep.mjs`
- `packages/geometry/benchmarks/uv-overlap.mjs`
- `packages/scene/benchmarks/clear-children.mjs`
- `packages/text/src/bidi/embedding-levels.d.ts`
- `packages/wasm-kernels/assembly/geometry-normals.ts`
- `packages/wasm-kernels/assembly/geometry-skinning.ts`
- `packages/wasm-kernels/assembly/geometry-transform.ts`
- `packages/wasm-kernels/assembly/particles.ts`
- `packages/wasm-kernels/assembly/physics-soft.ts`
- `packages/wasm-kernels/assembly/render.ts`
- `types/wasm/index.d.ts`

## Exports unreferenced anywhere

No other file imports these names, and their own module does not use them.

- `packages/assets/src/jxl-vardct-dequant.ts`: `JXL_DEFAULT_M_LF`
- `packages/assets/src/jxl-vardct-transforms.ts`: `JxlAcStrategyId`
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXArchive.ts`: `createArchiveResolver`, `isZipBuffer`, `readMtlxArchive`
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXDocument.ts`: `MaterialXDocument`
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXInterfaceValidation.ts`: `createStrictInterfaceValidator`
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXSurfaceMappings.ts`: `MaterialXSurfaceMappings`, `getSupportedSurfaceCategories`, `mappedGltfPbrInputs`, `mappedOpenPbrInputs`, `mappedStandardSurfaceInputs`
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXUtils.ts`: `getComponentCountForType`, `normalizeSpaceName`, `resolveTextureAddressMode`
- `packages/render-webgl/src/gl-program.ts`: `JOINTS1_ATTRIBUTE_LOCATION`, `WEIGHTS1_ATTRIBUTE_LOCATION`
- `packages/wasm-kernels/assembly/geometry-normals.ts`: `computeVertexNormalsF64Acc`
- `packages/wasm-kernels/assembly/geometry-skinning.ts`: `batchVertexSkinningF32`
- `packages/wasm-kernels/assembly/geometry-transform.ts`: `batchTransformGeometryF32`
- `packages/wasm-kernels/assembly/particles.ts`: `particleTurbulenceSampleAllF64`
- `packages/wasm-kernels/assembly/physics-soft.ts`: `computeNormalsIndexedF32`, `pbdClothStepDirectF64`
- `packages/wasm-kernels/assembly/render.ts`: `radixSortF64Indexed`, `radixSortFloat32Keys`

### Notes

- `packages/assets/src/jxl-vardct-dequant.ts` `JXL_DEFAULT_M_LF`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/assets/src/jxl-vardct-dequant.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'JXL_DEFAULT_M_LF' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/assets/src/jxl-vardct-transforms.ts` `JxlAcStrategyId`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/assets/src/jxl-vardct-transforms.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'JxlAcStrategyId' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXArchive.ts` `createArchiveResolver`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/fourjs/src/compat/addons/loaders/materialx/MaterialXArchive.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'createArchiveResolver' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXArchive.ts` `isZipBuffer`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/fourjs/src/compat/addons/loaders/materialx/MaterialXArchive.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'isZipBuffer' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXArchive.ts` `readMtlxArchive`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/fourjs/src/compat/addons/loaders/materialx/MaterialXArchive.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'readMtlxArchive' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXDocument.ts` `MaterialXDocument`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/fourjs/src/compat/addons/loaders/materialx/MaterialXDocument.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'MaterialXDocument' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXInterfaceValidation.ts` `createStrictInterfaceValidator`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/fourjs/src/compat/addons/loaders/materialx/MaterialXInterfaceValidation.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'createStrictInterfaceValidator' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXSurfaceMappings.ts` `MaterialXSurfaceMappings`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/fourjs/src/compat/addons/loaders/materialx/MaterialXSurfaceMappings.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'MaterialXSurfaceMappings' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXSurfaceMappings.ts` `getSupportedSurfaceCategories`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/fourjs/src/compat/addons/loaders/materialx/MaterialXSurfaceMappings.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'getSupportedSurfaceCategories' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXSurfaceMappings.ts` `mappedGltfPbrInputs`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/fourjs/src/compat/addons/loaders/materialx/MaterialXSurfaceMappings.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'mappedGltfPbrInputs' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXSurfaceMappings.ts` `mappedOpenPbrInputs`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/fourjs/src/compat/addons/loaders/materialx/MaterialXSurfaceMappings.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'mappedOpenPbrInputs' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXSurfaceMappings.ts` `mappedStandardSurfaceInputs`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/fourjs/src/compat/addons/loaders/materialx/MaterialXSurfaceMappings.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'mappedStandardSurfaceInputs' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXUtils.ts` `getComponentCountForType`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/fourjs/src/compat/addons/loaders/materialx/MaterialXUtils.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'getComponentCountForType' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXUtils.ts` `normalizeSpaceName`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/fourjs/src/compat/addons/loaders/materialx/MaterialXUtils.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'normalizeSpaceName' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXUtils.ts` `resolveTextureAddressMode`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/fourjs/src/compat/addons/loaders/materialx/MaterialXUtils.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'resolveTextureAddressMode' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/render-webgl/src/gl-program.ts` `JOINTS1_ATTRIBUTE_LOCATION`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/render-webgl/src/gl-program.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'JOINTS1_ATTRIBUTE_LOCATION' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/render-webgl/src/gl-program.ts` `WEIGHTS1_ATTRIBUTE_LOCATION`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/render-webgl/src/gl-program.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'WEIGHTS1_ATTRIBUTE_LOCATION' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/wasm-kernels/assembly/geometry-normals.ts` `computeVertexNormalsF64Acc`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/wasm-kernels/assembly/geometry-normals.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'computeVertexNormalsF64Acc' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/wasm-kernels/assembly/geometry-skinning.ts` `batchVertexSkinningF32`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/wasm-kernels/assembly/geometry-skinning.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'batchVertexSkinningF32' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/wasm-kernels/assembly/geometry-transform.ts` `batchTransformGeometryF32`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/wasm-kernels/assembly/geometry-transform.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'batchTransformGeometryF32' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/wasm-kernels/assembly/particles.ts` `particleTurbulenceSampleAllF64`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/wasm-kernels/assembly/particles.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'particleTurbulenceSampleAllF64' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/wasm-kernels/assembly/physics-soft.ts` `computeNormalsIndexedF32`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/wasm-kernels/assembly/physics-soft.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'computeNormalsIndexedF32' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/wasm-kernels/assembly/physics-soft.ts` `pbdClothStepDirectF64`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/wasm-kernels/assembly/physics-soft.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'pbdClothStepDirectF64' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/wasm-kernels/assembly/render.ts` `radixSortF64Indexed`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/wasm-kernels/assembly/render.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'radixSortF64Indexed' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.
- `packages/wasm-kernels/assembly/render.ts` `radixSortFloat32Keys`: Checked for a dynamic import() call with a LITERAL string specifier resolving to 'packages/wasm-kernels/assembly/render.ts' across the whole repo and found none. This scan can only see import() calls with a literal string specifier -- a dynamic import built from a variable or template literal (e.g. import(`./cmds/${name}.js`)) is invisible to it, so 'found none' means no LITERAL match was found, NOT that nothing imports this. 'radixSortFloat32Keys' may still be consumed via such a call. Also verify against consumption this scan cannot see at all (docs examples, published API surface, a runtime-built path/`new Worker(...)`) before deleting.

## Exports referenced in their own module

No other file imports these names, but their own module uses them.

- `packages/animation/src/track.ts`: `MultiTransformFastPlan`, `RevocableClaim`, `executeMultiTransformFastPlan`
- `packages/assets/src/bounded-raw-codec.ts`: `RawCodecSpec`
- `packages/assets/src/jxl-entropy.ts`: `AnsAliasTable`, `HybridUintConfig`
- `packages/assets/src/jxl-features.ts`: `JxlNoiseOptions`, `JxlQuantizedSpline`, `JxlSpline`
- `packages/assets/src/jxl-frame-header.ts`: `JxlFrameType`, `JxlRect`, `JxlRestorationFilter`, `JxlToc`
- `packages/assets/src/jxl-image-header.ts`: `JxlAnimationHeader`, `JxlColorDescription`, `JxlColorSpace`, `JxlExtraChannelType`, `JxlOpsinInverseMatrix`, `JxlPrimaries`, `JxlRenderingIntent`, `JxlSize`, `JxlToneMapping`, `JxlWhitePoint`, `JxlXy`, `defaultColorEncoding`, `readColorEncoding`
- `packages/assets/src/jxl-lf-global.ts`: `JxlLfChannelCorrelation`, `JxlQuantizer`
- `packages/assets/src/jxl-ma-tree.ts`: `FilteredMaTree`
- `packages/assets/src/jxl-modular-transforms.ts`: `MAX_MODULAR_CHANNELS`
- `packages/assets/src/jxl-modular.ts`: `ModularDecodeOptions`
- `packages/assets/src/jxl-render.ts`: `PATCH_ALPHA_WEIGHTED_ADD_ABOVE`
- `packages/assets/src/jxl-restoration.ts`: `JXL_DEFAULT_EPF_QUANT_MUL`, `JXL_DEFAULT_EPF_SHARP_LUT`
- `packages/assets/src/jxl-vardct-decode.ts`: `JxlHfGlobal`, `JxlHfPass`, `JxlVardctImage`
- `packages/assets/src/jxl-vardct-dequant.ts`: `quantInterpolate`, `quantMult`
- `packages/assets/src/jxl-vardct-transforms.ts`: `JxlAcStrategyInfo`
- `packages/assets/src/jxl-xyb.ts`: `JXL_DEFAULT_INVERSE_OPSIN_MATRIX`, `JXL_DEFAULT_OPSIN_BIAS`, `JxlOpsinInverseParams`
- `packages/assets/src/jxl.ts`: `JxlTextureSource`
- `packages/assets/src/legacy-texture-surface.ts`: `LegacySurface`
- `packages/assets/src/model-package.ts`: `maxModelEntries`
- `packages/assets/src/rhino-archive.ts`: `RhinoChunk`, `RhinoVersion`, `TCODE_CRC`, `TCODE_OPENNURBS_CLASS_DATA`, `TCODE_OPENNURBS_CLASS_END`, `TCODE_OPENNURBS_CLASS_USERDATA_HEADER`, `TCODE_OPENNURBS_CLASS_UUID`, `TCODE_SHORT`
- `packages/assets/src/rhino-curves.ts`: `RhinoSegmentVisitor`
- `packages/assets/src/rhino-geometry.ts`: `RhinoGeometryOptions`
- `packages/assets/src/rhino-light.ts`: `RhinoLightRecord`
- `packages/assets/src/rhino-subd-level.ts`: `SubDSavedPoints`
- `packages/assets/src/rhino-tables.ts`: `RhinoColor`, `RhinoLayerRecord`, `RhinoTables`
- `packages/assets/src/vtk-data.ts`: `VtkCells`
- `packages/fourjs/src/compat/addons/csm/CSM.ts`: `CSMParameters`, `CSMSplitMode`
- `packages/fourjs/src/compat/addons/csm/CSMFrustum.ts`: `CSMFrustumParameters`
- `packages/fourjs/src/compat/addons/exporters/GLTFExporter.ts`: `GLTFExporterOptions`, `GLTFExporterPlugin`, `GLTFWriter`
- `packages/fourjs/src/compat/addons/lights/LightProbeGenerator.ts`: `CubeFaceImage`, `CubePixelReader`, `CubeRenderTargetLike`, `CubeTextureLike`
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXArchive.ts`: `MaterialXArchiveData`, `ReadMtlxArchiveOptions`
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXDocument.ts`: `MaterialXDocumentOptions`
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXHextile.ts`: `MaterialXHextileResult`
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXInterfaceValidation.ts`: `MaterialXInterfaceValidator`, `MaterialXValidatableNode`, `MaterialXValidatablePort`
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXLog.ts`: `MaterialXLogEntry`, `MaterialXLogLevel`
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXSurfaceMappings.ts`: `MaterialXSurfaceInputs`, `MaterialXSurfaceMapper`, `applyGltfPbrSurface`, `applyOpenPbrSurface`, `applyStandardSurface`, `applySurfaceUnlit`, `surfaceMapperRegistry`
- `packages/fourjs/src/compat/addons/loaders/materialx/MaterialXUtils.ts`: `TEXTURE_ADDRESS_MODE_WRAPPING`, `WrappingMode`, `isBooleanNode`
- `packages/fourjs/src/compat/addons/loaders/materialx/compile/MaterialXCompileRegistry.ts`: `MaterialXCompileContext`, `MaterialXCompileNode`
- `packages/fourjs/src/compat/addons/misc/ConvexObjectBreaker.ts`: `BreakableMesh`, `CutByPlaneOutput`
- `packages/fourjs/src/compat/addons/utils/GeometryCompressionUtils.ts`: `NormalCompressionEncoding`
- `packages/fourjs/src/compat/addons/utils/MeshletGeometryUtils.ts`: `CreateMeshletsOptions`, `MeshletResult`
- `packages/fourjs/src/compat/addons/utils/UVsDebug.ts`: `UVsDebugCanvas`
- `packages/fourjs/src/compat/image-utils.ts`: `imageSurface`
- `packages/fourjs/src/compat/json-resources.ts`: `JsonLibraries`
- `packages/fourjs/src/inspector-texture-display.ts`: `PreviewImage`
- `packages/fourjs/src/scene-serializers.ts`: `CANVAS_VIEW_NODE_TYPE`
- `packages/fourjs/src/skyscraper-interior.ts`: `RoomRandom`
- `packages/fourjs/src/three-primitive-surface.ts`: `MAXIMUM_DOCUMENT_PRIMITIVE_VERTICES`
- `packages/fourjs/src/visibility-shader.ts`: `visibilityGeometryShader`
- `packages/geometry/src/fill-work.ts`: `FillRingsWork`
- `packages/geometry/src/geometry.ts`: `nextGeometryIdentifier`
- `packages/geometry/src/path-boolean.ts`: `MAXIMUM_BOOLEAN_WORK`, `ringsContain`
- `packages/geometry/src/sculpt-relaxation.ts`: `SculptFace`
- `packages/geometry/src/svg-document.ts`: `parseTransform`
- `packages/geometry/src/tessellation.ts`: `MAXIMUM_STROKE_VERTICES`
- `packages/geometry/src/work-limit.ts`: `MAXIMUM_GROUPED_INDICES`
- `packages/input/src/triangle-data.ts`: `PreparedRay`
- `packages/materials/src/shader-code-wrappers.ts`: `ShaderTslFnCall`
- `packages/materials/src/shader-graph.ts`: `analyzeShaderNodeType`
- `packages/materials/src/shader-js.ts`: `SHADER_JS_LANGUAGE`
- `packages/materials/src/shader-tangent-frame.ts`: `shaderTangentViewFrame`
- `packages/materials/src/shader-tsl-fn-call.ts`: `ShaderTslFnHost`, `ShaderTslFnResolved`
- `packages/math/src/quaternion.ts`: `setQuaternionFromBasis`
- `packages/particles/src/emitter.ts`: `EmitterRampInternals`
- `packages/particles/src/fields.ts`: `FIELD_RADIAL`, `FIELD_SPRING`, `FIELD_TURBULENCE`, `FIELD_VOLUME_BOX`, `FIELD_VOLUME_SPHERE`, `FIELD_WIND`, `sampleTurbulenceInto`
- `packages/particles/src/pool.ts`: `PoolInternals`
- `packages/physics-rapier/src/snapshot-meta.ts`: `RestoredSolverWorld`, `SnapshotTableRules`, `SnapshotTables`
- `packages/physics-soft/src/pbd.ts`: `PbdTuning`
- `packages/render-webgl/src/gl-batch.ts`: `INSTANCE_MODEL_LOCATION`, `INSTANCE_NORMAL_LOCATION`
- `packages/render-webgl/src/gl-probe-grid-registry.ts`: `GlProbeGridPipeline`
- `packages/render-webgl/src/gl-program.ts`: `fogFragment`
- `packages/render-webgl/src/gl-standard.ts`: `NORMAL_TEXTURE_UNIT`, `OCCLUSION_TEXTURE_UNIT`, `SPECULAR_TEXTURE_UNIT`
- `packages/render-webgpu/src/wgpu-compute.ts`: `StorageAttributeDescriptor`, `StorageAttributeUploadLayout`
- `packages/render-webgpu/src/wgpu-lit.ts`: `INSTANCE_BUFFER_LAYOUT`, `INSTANCE_SHADER_LOCATION_BASE`, `INSTANCE_STRIDE_BYTES`
- `packages/render-webgpu/src/wgpu-pipeline-memo.ts`: `MutableWgpuPipelineRequest`, `WgpuPipelineRequest`
- `packages/render-webgpu/src/wgpu-skinning.ts`: `JOINT_TEXTURE_BINDING`, `JOINT_TEXTURE_INFO_BINDING`, `JOINT_TEXTURE_INFO_STRIDE`, `createJointPaletteTextureBindGroupLayout`
- `packages/render-webgpu/src/wgpu-texture.ts`: `compressedFeature`
- `packages/render-webgpu/src/wgpu-unlit.ts`: `morphNormalShaderLocation`, `morphPositionShaderLocation`
- `packages/render/src/texture.ts`: `textureChainBytes`
- `packages/render/src/wood-shader-registration.ts`: `WoodShaderRegistration`
- `packages/serialization/src/four-binary-writer.ts`: `assertWellFormedKey`
- `packages/text/src/bidi/embedding-levels.d.ts`: `EmbeddingLevelsResult`
- `packages/text/src/sfnt/charstring.ts`: `CharstringContext`
- `packages/ui/src/editor/code-editor-actions.ts`: `CodeEditorActionHost`
- `packages/ui/src/editor/code-editor-dom-bridge.ts`: `CodeEditorDOMBridgeHost`, `CodeEditorWidgetWiringHost`
- `packages/ui/src/editor/code-editor-session.ts`: `CodeEditorSessionHost`
- `packages/ui/src/editor/diff-editor-helpers.ts`: `MAX_SPLIT_RATIO`, `MIN_SPLIT_RATIO`, `createInlineDeletedZoneNode`, `createSpacerZoneNode`
- `packages/ui/src/editor/interaction/cursor-helpers.ts`: `TaggedCursorEntry`, `mergeTwoTaggedEntries`, `shouldMergeSortedSelections`
- `packages/ui/src/editor/language/language-registry-store.ts`: `isDefinitionArray`, `selectorMatches`
- `packages/ui/src/editor/model/piece-tree-node.ts`: `BuiltPieceTreeChunks`, `LineStartNodeResult`, `LineStartsResult`, `NODE_BLACK`, `NODE_RED`, `NodeColor`, `NodePosition`, `SnapshotEntry`, `charCodeAtOffset`, `computeLineStarts`, `createSentinel`, `getLineFeedCnt`, `isHighSurrogate`
- `packages/ui/src/editor/model/text-model-types.ts`: `IndexedValidatedEdit`, `buildLineStartsLF`, `escapeRegExp`, `isWordBoundaryChar`, `lfIndexToPosition`, `matchesWordBoundaries`
- `packages/ui/src/editor/view/viewport-layout.ts`: `getSafeZoneHeight`, `isModelLineHiddenInIndex`
- `packages/ui/src/editor/widgets/widget-managers.ts`: `FuzzyMatch`

## Exports not classified

The analysis could not read the source of these names.

_None._
