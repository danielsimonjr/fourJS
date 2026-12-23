# Babylon.js asset and tooling comparison

Baseline fourJS `373be66`. Reference packages [core](https://www.npmjs.com/package/@babylonjs/core/v/9.40.0), [loaders](https://www.npmjs.com/package/@babylonjs/loaders/v/9.40.0), [serializers](https://www.npmjs.com/package/@babylonjs/serializers/v/9.40.0) and [inspector](https://www.npmjs.com/package/@babylonjs/inspector/v/9.40.0) were reviewed at 9.40.0. None of them is installed here. Paths on the reference side start at those published package roots. The [upstream source](https://github.com/BabylonJS/Babylon.js/tree/master/packages/dev) evolves independently.

The variants and GLB probes below compare fourJS with behavior recorded from 9.40.0. Other rows map source and test evidence to work still needed. “Partial” means an overlapping operation exists. “Gap” identifies a missing workflow in the reviewed paths. “Decision” calls for a scope or interoperability choice. No whole-format or browser equivalence follows from passing parser tests.

## Loading and ownership

Paths on the fourJS side use package-relative names under [packages](../packages). Each test name points to that package's `tests/` folder.

| Reference                                                                                          | fourJS evidence                                                                                                                        | Boundary and next verification                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| core `Loading/sceneLoader.d.ts` plugin registration, mesh import, append, scene and animation load | assets `src/loader-registry.ts`, `src/loading-lifecycle.ts`, `loader-contracts-r187.test.mjs` and fourjs `src/exports/importers.ts`    | Partial. Named loaders and URL handlers leave selection to callers. Compare explicit format hints, extensionless bytes, duplicate handlers, name filtering and failed append without partial scene mutation.                                                   |
| core `Misc/assetsManager` task queue and callbacks                                                 | assets `src/asset-manager.ts`, `src/asset-dependencies.ts`, `asset-manager.test.ts`, `asset-dependencies.test.ts`                      | Partial. URL plus loader identity governs sharing. Exercise one canceled waiter, final release, dependency failure, retry, unknown content length and ordering of progress versus completion. Preserve per-waiter accounting.                                  |
| core `Offline/IOfflineProvider` and `Offline/database`                                             | assets `src/manifest.ts`, `src/content-hash.ts`, `manifest.test.ts`, `content-hash.test.ts`                                            | Gap in persistent offline workflow. Test cold and warm loads, changed hashes, exhausted quota and corrupt entries with an injected store before choosing browser persistence.                                                                                  |
| core `assetContainer.d.ts` instantiate, move, add, remove, merge animations and dispose            | fourjs `src/gltf.ts`, `gltf.test.ts`, `gltf-shared-scenes.test.mjs`                                                                    | Partial. `instantiateGltf` creates independent nodes and materials while sharing geometry, textures and clips. Test selective detach, two live instances, skeleton remapping, disposal in both orders and failure rollback before generalizing across formats. |
| loaders `glTF/1.0`, `glTF/2.0`, `glTF/glTFValidation`                                              | assets `src/gltf.ts`, `gltf.test.ts`, `gltf-resource-path.test.mjs`                                                                    | Partial. fourJS checks for a 2.x header and validates input locally. Keep legacy 1.x migration separate. Run an independent validator on emitted files and compare external URIs, sparse data, skins, morphs, cameras and scene selection.                     |
| loaders `OBJ`, `STL`, `FBX`, `BVH`, `USD`                                                          | assets `obj.test.ts`, `stl.test.ts`, `fbx-skin.test.ts`, `fbx-animation.test.ts`, `bvh.test.ts`, `usd-compose.test.ts`, `usdc.test.ts` | Partial. Compare negative OBJ indices and material libraries, binary STL normals, FBX axes and bind matrices, BVH channel order and USD composition and units. Record world-space points and sampled poses after assembly.                                     |
| loaders `SPLAT/gaussianSplattingStream` and `gaussianSplattingResidencyController`                 | assets `gaussian-splat.test.ts`, `ksplat.test.ts`, `spz.test.ts`, `gltf-gaussian-splats.test.ts`                                       | Partial. Separate decoding from page residency. Measure peak decoded bytes and visible count during camera reversal, aborted downloads and page eviction. Standalone SPZ decoding does not establish glTF SPZ integration.                                     |

## Directional glTF extension ledger

Count one declaration module per extension in each published `glTF/2.0/Extensions` directory. Exclude helper, metadata, type and pure entry points. Match exact identifiers against the specified fourJS source files. **24 of 43** loader names and **16 of 26** writer names occur. These are search results, with no behavioral credit. A plugin may supply additional behavior. Loading an extension, retaining its fields, drawing it and writing it are separate tests.

| Names                                                                                                                                                                                        | Import                                                         | Export                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------ |
| `EXT_mesh_gpu_instancing`, `KHR_lights_punctual`, `KHR_texture_transform`                                                                                                                    | Found                                                          | Found                    |
| `KHR_materials_` followed by anisotropy, clearcoat, diffuse_roughness, diffuse_transmission, dispersion, emissive_strength, ior, iridescence, sheen, specular, transmission, unlit or volume | Found                                                          | Found                    |
| `EXT_texture_avif`, `EXT_texture_webp`, `KHR_draco_mesh_compression`, `KHR_texture_basisu`                                                                                                   | Requires enabled decoder or transcoder for required extensions | Gap                      |
| `EXT_meshopt_compression`, `KHR_gaussian_splatting`, `KHR_mesh_quantization`                                                                                                                 | Found, first two conditional on configuration                  | Outside writer inventory |
| `EXT_lights_area`, `KHR_interactivity`, `KHR_materials_coat`, `KHR_materials_fuzz`, `KHR_materials_scatter`                                                                                  | Gap                                                            | Gap                      |
| `KHR_materials_variants`                                                                                                                                                                     | Required and optional, selection and reset                     | Outside writer inventory |
| `EXT_lights_ies`, `EXT_lights_image_based`, `KHR_animation_pointer`, `KHR_gaussian_splatting_compression_spz`, `KHR_materials_pbrSpecularGlossiness`, `KHR_materials_volume_scatter`         | Gap                                                            | Outside writer inventory |
| `KHR_node_hoverability`, `KHR_node_selectability`, `KHR_node_visibility`, `KHR_xmp_json_ld`, `MSFT_audio_emitter`, `MSFT_lod`, `MSFT_minecraftMesh`, `MSFT_sRGBFactors`                      | Gap                                                            | Outside writer inventory |
| `KHR_materials_openpbr`                                                                                                                                                                      | Outside loader inventory                                       | Gap                      |

Reproduce from the repository root after extracting the two npm tarballs under a temporary directory. Each command uses an isolated package folder. No reference dependency belongs in the shipping runtime.

```sh
audit=$(mktemp -d)
export audit
for pkg in loaders serializers; do
  mkdir "$audit/$pkg"
  (cd "$audit/$pkg" && tar -xzf "$(npm pack --silent "@babylonjs/$pkg@9.40.0")")
done
python3 - <<'PY'
from pathlib import Path
import os, re
sources = {
    "loaders": ["assets/src/gltf.ts", "assets/src/gltf-meshopt.ts"],
    "serializers": ["geometry/src/glb-export.ts", "fourjs/src/export-mesh-scene.ts"],
}
pattern = r"(?:EXT|KHR|MSFT)_\w+"
for pkg, files in sources.items():
    root = Path(os.environ["audit"], pkg, "package/glTF/2.0/Extensions")
    names = {p.name[:-5] for p in root.glob("*.d.ts") if re.fullmatch(pattern, p.name[:-5])}
    local = set(re.findall(pattern, "\n".join(Path("packages", f).read_text() for f in files)))
    print(pkg, len(names & local), len(names), sorted(names - local))
PY
```

### Material variants and GLB interchange

[Issue #1763](https://github.com/danielsimonjr/fourJS/issues/1763) started with an observable difference. The reference loader switched from `base` to `leaf` on a triangle. At the baseline fourJS refused a required `KHR_materials_variants` declaration and kept the base material when optional. The native loader now accepts both declarations, validates root names and primitive mappings and exposes a selector on each instance.

```js
import { instantiateGltf } from "fourJS";

const instance = instantiateGltf(asset);
if (instance.materialVariants.includes("summer")) {
  instance.selectMaterialVariant("summer");
  instance.selectMaterialVariant(null); // Restore each primitive's original material.
}
```

An unknown name throws before any material changes. Unmapped primitives use their originals. The selection covers all scenes in the instance and leaves other instances of the same asset untouched. The parser rejects ambiguous names, repeated assignments, empty mappings, out-of-range references, splat material switches and incompatible UV layouts. Export captures the currently bound material when material writing is enabled. Variant alternatives do not survive export.

After building, run `node --test tools/reference/babylon/assets.test.mjs`. The [paired test](../tools/reference/babylon/assets.test.mjs) constructs a little-endian GLB from the [shared fixture](../tools/reference/babylon/scene.mjs) without remote assets. The same GLB was loaded in a right-handed Babylon.js 9.40.0 NullEngine scene with automatic animation playback off. The test expects the variant names, base and selected RGB values and reset behavior that Babylon reported.

- The asymmetric mesh has a nonuniformly scaled parent. Its first bind-pose vertex transforms to `[-1, 1, -3]`. The test reads fourJS's export back with the fourJS loader and checks it with the Khronos glTF validator. For the other direction it loads a [GLB written by Babylon's `GLTF2Export`](../tools/reference/babylon/recorded/roundtrip.glb). Both directions check that point, metalness 0.25, roughness 0.75, a one-joint skin, a morph target and translation and influence values at 0, 0.5 and 1 seconds. Match the mesh by name and mesh binding because the reference serializer can emit another transform of the same name. Babylon 9.40.0 also imported the fourJS export with these values when the test was recorded. That import no longer runs.
- Invalid buffer offsets, a 32-byte limit and a forbidden remote URI exercise refusal. The URI test requires zero transport calls. Separate package tests cover malformed mappings, duplicate indices, reset, independent instances and unmapped primitives.
- The reloaded fourJS asset reports disposal. This check does not measure heap or GPU lifetime. No GPU drawing, deformed pixel comparison, embedded texture transcoding or native `.babylon` schema conversion is asserted.

## Serialization, inspection and extensions

| Reference                                                               | fourJS evidence                                                                                                                                                              | Boundary and next verification                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| core `Misc/sceneSerializer`, `Loading/Plugins/babylonFileLoader`        | serialization `src/format.ts`, `src/serializer.ts`, `src/migration.ts`, `untrusted.test.ts`, fourjs `scene-serializers.test.ts`                                              | Decision. Native versioned documents, binary readers and registered component types have their own schema. A .babylon bridge needs a declared subset, ID and parent mapping, camera and light units, resource resolution and explicit diagnostics for unsupported records. |
| core `Misc/sceneRecorder` track, getDelta and ApplyDelta                | diagnostics `src/recorder.ts`, `replay-player.test.ts`, serialization `parent-links.test.ts`                                                                                 | Gap. Deterministic replay does not demonstrate applying document edits. Check add, update, move and delete with stable IDs, stale base revisions, cyclic parenting and transactional rollback.                                                                             |
| serializers `glTF`, `OBJ`, `stl`, `USDZ`                                | geometry `glb-export.test.ts`, fourjs `src/exports/exporters.ts`, `export-mesh-scene.test.ts`, `usdz-skin-export.test.ts`, [writer inventory](R187-EXPORTERS.md)             | Partial. Cross-load both directions, compare world bounds, material channels, tangent sign, UV orientation, morph weights and skin poses. Include JSON with external resources and binary output. Test format-specific losses explicitly.                                  |
| serializers `3MF/3mfSerializer` and `BVH/bvhSerializer`                 | fourjs `src/three-mf.ts`, `src/bvh.ts`, assets `three-mf.test.ts`, `bvh.test.ts`                                                                                             | Gap in reviewed writer exports. For 3MF validate archive relationships, units, indices and multiple objects. For BVH round-trip root motion, joint order, frame intervals and noncommuting Euler rotations.                                                                |
| core `Debug/debugLayer`, inspector `ShowInspector`                      | fourjs `src/inspector-parameters.ts`, `src/inspector-settings.ts`, `src/inspector-shader-graph.ts`, browser `inspector-parameters.spec.ts`, `inspector-graph-editor.spec.ts` | Partial. Verify selecting a live entity, editing a value, undoing, switching scenes and repeated mount and teardown. Check focus restoration and per-scene listener counts.                                                                                                |
| core `Instrumentation/engineInstrumentation` and `sceneInstrumentation` | diagnostics `stats.test.ts`, `resource-audit.test.ts`, fourjs `src/inspector-performance.ts`, `inspector-memory.test.ts`                                                     | Partial. Define frame boundaries and CPU versus GPU timing, sample the same scene twice and report unavailable counters separately from zero.                                                                                                                              |
| inspector `StartInspectable` and CLI documented in the package README   | fourjs `src/inspector-console.ts`, diagnostics `src/debug-overlay.ts`                                                                                                        | Decision. A local console does not establish a remote inspection protocol. Keep remote connectivity off by default. Define authorization, allowed read operations, data redaction and session disposal before exposing inspection outside the application.                 |
| loaders `dynamic`, core `Loading/sceneLoader`, inspector tooling        | fourjs `src/plugins.ts`, `plugins.test.ts`, `editor-tools.test.ts`, core `plugin.test.ts`                                                                                    | Partial. Check registration order, duplicate providers, lazy imports, unloading and isolation between applications. Keep shader operators, loaders, serializers and editor tools on their native capability boundaries.                                                    |
| loaders `glTF/2.0/Extensions/KHR_interactivity`, core `FlowGraph`       | assets `src/gltf.ts` required extension gate, fourjs `src/inspector-shader-graph.ts`                                                                                         | Decision. A shader graph does not supply scene behavior. Require an allowlist of operations, bounded event processing, deterministic ordering and cancellation before accepting interactive documents.                                                                     |

The review covers the four named published packages only. Hosted playgrounds, sandbox hosting, standalone node editors, DCC exporters, third-party plugins and platform-specific native wrappers require separate product decisions. Their availability in the wider ecosystem contributes no engine coverage here.

## Recommended delivery order

1. **P0 — fixtures and failure handling.** Store hand-authored assets with source, reference version and expected machine-readable observations. For each extension test required and optional use, missing codec, malformed indices, byte limits and cleanup. Preserve [untrusted-content controls](guides/security-and-untrusted-content.md). No implicit downloads or execution from input data.
2. **P1 — animation pointers.** Extend the variant fixture to bind a bounded set of pointer targets such as base color and camera field of view. Compare values at keys and midpoints, reject invalid paths and prevent cross-instance writes.
3. **P1 — ownership and interchange.** Specify who owns decoded data before implementing bulk attach and detach. Demonstrate rollback on a missing texture and zero retained resources after final disposal. Use one skinned, animated model for the two-direction GLB check. Normalize handedness and declared units before numerical comparisons.
4. **P2 — remaining writers and tools.** Split BVH, 3MF, streaming, offline storage and inspector lifecycle into independent fixtures. Keep wire schemas, persistent stores and remote inspection subject to explicit architecture decisions where they alter public contracts.

### Local verification

From the repository root, the following commands passed at the baseline. The assets subset ran 280 tests in six files. Serialization ran 325 tests in fourteen files. The other test references above are evidence locations. The paired GLB command above runs separately. Browser, GPU and codec integration remain outside this run.

```sh
(cd packages/assets && bun run test tests/gltf*.test.ts tests/asset-manager.test.ts --maxWorkers=2)
(cd packages/serialization && bun run test --maxWorkers=2)
```
