# Babylon.js asset and tooling comparison

Baseline fourJS `373be66`. Reference packages [core](https://www.npmjs.com/package/@babylonjs/core/v/9.40.0), [loaders](https://www.npmjs.com/package/@babylonjs/loaders/v/9.40.0), [serializers](https://www.npmjs.com/package/@babylonjs/serializers/v/9.40.0) and [inspector](https://www.npmjs.com/package/@babylonjs/inspector/v/9.40.0) are pinned to 9.40.0. Paths on the reference side start at those published package roots. The [upstream source](https://github.com/BabylonJS/Babylon.js/tree/master/packages/dev) evolves independently.

Only the variants probe below directly compares runtime behavior. Other rows map source and test evidence to work still needed. “Partial” means an overlapping operation exists. “Gap” identifies a missing workflow in the reviewed paths. “Decision” calls for a scope or interoperability choice. No whole-format or browser equivalence follows from passing parser tests.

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

Count one declaration module per extension in each published `glTF/2.0/Extensions` directory. Exclude helper, metadata, type and pure entry points. Match exact identifiers against the specified fourJS source files. **23 of 43** loader names and **16 of 26** writer names occur. These are search results, with no behavioral credit. A plugin may supply additional behavior. Loading an extension, retaining its fields, drawing it and writing it are separate tests.

| Names                                                                                                                                                                                                          | Import                                                         | Export                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------ |
| `EXT_mesh_gpu_instancing`, `KHR_lights_punctual`, `KHR_texture_transform`                                                                                                                                      | Found                                                          | Found                    |
| `KHR_materials_` followed by anisotropy, clearcoat, diffuse_roughness, diffuse_transmission, dispersion, emissive_strength, ior, iridescence, sheen, specular, transmission, unlit or volume                   | Found                                                          | Found                    |
| `EXT_texture_avif`, `EXT_texture_webp`, `KHR_draco_mesh_compression`, `KHR_texture_basisu`                                                                                                                     | Requires enabled decoder or transcoder for required extensions | Gap                      |
| `EXT_meshopt_compression`, `KHR_gaussian_splatting`, `KHR_mesh_quantization`                                                                                                                                   | Found, first two conditional on configuration                  | Outside writer inventory |
| `EXT_lights_area`, `KHR_interactivity`, `KHR_materials_coat`, `KHR_materials_fuzz`, `KHR_materials_scatter`                                                                                                    | Gap                                                            | Gap                      |
| `EXT_lights_ies`, `EXT_lights_image_based`, `KHR_animation_pointer`, `KHR_gaussian_splatting_compression_spz`, `KHR_materials_pbrSpecularGlossiness`, `KHR_materials_variants`, `KHR_materials_volume_scatter` | Gap                                                            | Outside writer inventory |
| `KHR_node_hoverability`, `KHR_node_selectability`, `KHR_node_visibility`, `KHR_xmp_json_ld`, `MSFT_audio_emitter`, `MSFT_lod`, `MSFT_minecraftMesh`, `MSFT_sRGBFactors`                                        | Gap                                                            | Outside writer inventory |
| `KHR_materials_openpbr`                                                                                                                                                                                        | Outside loader inventory                                       | Gap                      |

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

### Observed difference in material variants

Use this minimal document in a scratch ESM module with `@babylonjs/core` and `@babylonjs/loaders` 9.40.0 installed. The position buffer is little-endian on the tested host.

```js
import { NullEngine, Scene, ImportMeshAsync } from "@babylonjs/core";
import "@babylonjs/loaders/glTF/index.js";
import { KHR_materials_variants as variants } from "@babylonjs/loaders/glTF/2.0/Extensions/KHR_materials_variants.js";
const name = "KHR_materials_variants";
const bytes = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
const doc = {
  asset: { version: "2.0" },
  extensionsUsed: [name],
  extensionsRequired: [name],
  extensions: { [name]: { variants: [{ name: "summer" }] } },
  buffers: [
    {
      uri: "data:application/octet-stream;base64," + bytes.toString("base64"),
      byteLength: 36,
    },
  ],
  bufferViews: [{ buffer: 0, byteLength: 36 }],
  accessors: [
    {
      bufferView: 0,
      componentType: 5126,
      count: 3,
      type: "VEC3",
      min: [0, 0, 0],
      max: [1, 1, 0],
    },
  ],
  materials: [{ name: "base" }, { name: "leaf" }],
  meshes: [
    {
      primitives: [
        {
          attributes: { POSITION: 0 },
          material: 0,
          extensions: {
            [name]: { mappings: [{ material: 1, variants: [0] }] },
          },
        },
      ],
    },
  ],
  nodes: [{ mesh: 0 }],
  scenes: [{ nodes: [0] }],
  scene: 0,
};
const engine = new NullEngine();
const { meshes } = await ImportMeshAsync(
  "data:" + JSON.stringify(doc),
  new Scene(engine),
  { pluginExtension: ".gltf" },
);
console.log(variants.GetAvailableVariants(meshes[0]), meshes[1].material.name);
variants.SelectVariant(meshes[0], "summer");
console.log(meshes[1].material.name);
engine.dispose();
```

The null engine returned `["summer"]` and changed the primitive's material from `base` to `leaf`. For the fourJS probe, reuse the document creation block and run the following from the repository root with Bun.

```js
import { createGltfLoader } from "./packages/assets/src/gltf.ts";
for (const required of [[name], []]) {
  doc.extensionsRequired = required;
  const buffer = new TextEncoder().encode(JSON.stringify(doc)).buffer;
  try {
    const asset = await createGltfLoader().load(
      { ok: true, status: 200, arrayBuffer: async () => buffer },
      "/model.gltf",
    );
    console.log(asset.meshes[0].primitives[0].material);
    asset.dispose();
  } catch (error) {
    console.log(error.context);
  }
}
```

fourJS refused the required case at `extensionsRequired` and warned and kept material index 0 in the optional case. Preserve this distinction for unsupported extensions. The reference test exercises material selection without rendering pixels.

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
2. **P1 — material variants and animation pointers.** Start with the triangle above. Add reset, repeated selection, invalid mappings, multiple primitives and independent instances. Then bind a bounded set of pointer targets such as base color and camera field of view. Compare values at keys and midpoints, reject invalid paths and prevent cross-instance writes.
3. **P1 — ownership and interchange.** Specify who owns decoded data before implementing bulk attach and detach. Demonstrate rollback on a missing texture and zero retained resources after final disposal. Use one skinned, animated model for the two-direction GLB check. Normalize handedness and declared units before numerical comparisons.
4. **P2 — remaining writers and tools.** Split BVH, 3MF, streaming, offline storage and inspector lifecycle into independent fixtures. Keep wire schemas, persistent stores and remote inspection subject to explicit architecture decisions where they alter public contracts.

### Local verification

From the repository root, the following commands passed at the baseline. The assets subset ran 280 tests in six files. Serialization ran 325 tests in fourteen files. The other test references above are evidence locations. Browser, GPU, codec integration and cross-engine export suites were outside this run.

```sh
(cd packages/assets && bun run test tests/gltf*.test.ts tests/asset-manager.test.ts --maxWorkers=2)
(cd packages/serialization && bun run test --maxWorkers=2)
```
