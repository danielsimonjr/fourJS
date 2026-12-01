# r187 shader accessor inventory

Three.js r187 exposes **193 public names across 44 accessor source modules**. The published `three/tsl` entry point exposes all 193 names, comprising 61 callable functions, 107 node values and 25 node class constructors. The published `three/webgpu` entry point re-exports those same 25 constructors. Each of the 193 identifies a distinct source binding in this directory. The core `three` entry point contributes zero. [Pinned source](https://github.com/mrdoob/three.js/tree/r187/src/nodes/accessors)

At fourJS main [`b2758663`](https://github.com/danielsimonjr/fourJS/commit/b275866373d10e3e4ede27fef54cdf66e93fc49d), the linked tests exercise **20 of 193** accessor names. Open PRs exercise **152 additional names**. The remaining **21** still need a named reference comparison. These counts track documented behavior, including inputs to larger comparisons. [Math and utility inventory](R187-TSL-MATH-UTILITIES.md)

## Compared on main

The following fixtures compare an accessor operation or its sampled data directly.

- `texture`, `uv`. Automatic and explicit geometry UVs, constant level zero, and zero gradients on serialized node materials. Native and r187 pixel readbacks use the same input texture. [Fixture](../tests/browser/fixtures/three-texture-nodes-page.ts)
- `textureLoad`, `texture3DLoad`, `textureSize`. Integer texel coordinates, 2D array layers, volume slices and reported mip dimensions. The r187 WebGPU volume case uses its populated base level. [Fixture](../tests/browser/fixtures/texel-load-page.ts)
- `storage`. A WebGPU compute pass writes vector elements. The fragment shader indexes the buffer and both renderers read back the result. [Fixture](../tests/browser/fixtures/computed-storage-page.ts)

The following fixtures exercise an accessor as part of a larger comparison. Each result establishes the integrated use described here.

- `instancedArray`. Bitonic sorting reads and rewrites an instanced unsigned-integer array. The fixture compares sorted words and permutation indices. [Fixture](../tests/browser/fixtures/gpu-sort-page.ts)
- `positionLocal`. A translated local-position expression supplies triplanar projection coordinates. Both renderers sample the resulting pattern. [Fixture](../tests/browser/fixtures/triplanar-texture-page.ts)
- `texture3D`. Three samples linearly filtered 3D opacity and radiance fields in a cone gather. The native sampler consumes the same source values and compares the resulting irradiance. [Fixture](../tests/browser/fixtures/voxel-irradiance-reference.mjs)

Additional merged comparisons cover these named operations.

- `positionGeometry`. The clip-position control multiplies an authored position by 0.7. Native and r187 render the resulting coverage and interpolated UV colors. [Fixture](../tests/browser/fixtures/billboard-shader-page.mjs)
- `textureBicubic`, `textureBicubicLevel`. Cubic sampling across 64 coordinates, seven mip settings and clamp/repeat wrapping. Both backends compare against linear controls. [Fixture](../tests/browser/fixtures/bicubic-texture-page.mjs)
- `uniformArray`. Dynamic indexing and two uploads across 16 scalar, vector and matrix element types on WebGL2 and WebGPU. [Fixture](../tests/browser/fixtures/uniform-array-page.mjs)
- `TBNViewMatrix`, `bentNormalView`, `parallaxDirection`, `parallaxUV`, `tangentViewFrame`, `bitangentViewFrame`. Tangent and bitangent outputs, tangent-basis matrix, displaced coordinates and bent normals on ordinary, mirrored, collapsed and authored-tangent geometry. [Fixture](../tests/browser/fixtures/shader-tangent-frame-page.mjs)
- `texture3DLevel`. A volume lookup at explicit level zero. The same PR compares default 3D coordinates, filtered volume normals at the center and at boundaries, and a 2D texture blur method. [Fixture](../tests/browser/fixtures/volume-normal-page.mjs)

## In open pull requests

- `reference`, `userData`, `materialReference`, `rendererReference`. Property values and textures change across three draws per backend. Shared materials read object-specific bindings. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/shader-property-bindings-page.mjs)
- `cameraFar`, `cameraIndex`, `cameraNear`, `cameraNormalMatrix`, `cameraPosition`, `cameraProjectionMatrix`, `cameraProjectionMatrixInverse`, `cameraViewMatrix`, `cameraViewport`, `cameraWorldMatrix`. Compare live camera matrix columns, position, clipping planes, physical viewport and view index with a moving perspective camera, an orthographic camera and an array of two views. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/camera-shader-page.mjs)
- `Object3DNode`, `ModelNode`. Construct both public node classes and compare their six scope updates against captured and explicit poses, including an explicit camera direction and a geometry change. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/packages/render/tests/shader-transform-reference.test.mjs)
- `clipSpace`, `modelViewProjection`, `positionPrevious`, `positionView`, `positionViewDirection`, `positionWorld`, `positionWorldDirection`. Interpolate default and authored local/previous vertices, world and view directions, and homogeneous clip coordinates through perspective and orthographic camera draws. Authored vertex clip output is checked independently from conventional model-view projection, along with reconstructed view positions and view direction. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/shader-transform-page.mjs)
- `normalGeometry`, `normalLocal`, `normalFlat`, `normalViewGeometry`, `normalWorldGeometry`, `normalView`, `normalWorld`, `clearcoatNormalView`, `transformNormal`, `transformNormalToView`. Compare raw, flat, view and world normals, missing geometry normals, smooth back faces, separate authored base/clearcoat normals, and inverse-transpose transforms under nonuniform scaling. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/shader-mesh-normal-frames.mjs)
- `objectDirection`, `objectPosition`, `objectRadius`, `objectScale`, `objectViewPosition`, `objectWorldMatrix`, `modelDirection`, `modelPosition`, `modelRadius`, `modelScale`, `modelViewPosition`, `modelWorldMatrix`, `modelWorldMatrixInverse`, `modelNormalMatrix`, `modelViewMatrix`, `mediumpModelViewMatrix`, `highpModelViewMatrix`, `highpModelNormalViewMatrix`. Per-object and per-draw model transforms, including explicit separate objects, two poses, view and world normals, radius, and every matrix column. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/shader-transform-page.mjs)
- `tangentGeometry`, `tangentLocal`, `tangentView`, `tangentWorld`, `bitangentGeometry`, `bitangentLocal`, `bitangentView`, `bitangentWorld`. Read authored tangent attributes and positive/negative handedness, local/view/world tangent and bitangent axes, and derivative-based view axes where geometry lacks tangents. Each r187 bitangent scope is evaluated in its own material. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/shader-mesh-normal-frames.mjs)
- `backgroundIntensity`, `backgroundBlurriness`, `backgroundRotation`. Read intensity, blur and every rotation-matrix column across empty, color, rotated cube and UV-texture backgrounds, including restoration and clearing. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/background-properties-page.mjs)
- `lightPosition`, `lightProjectionUV`, `lightShadowMatrix`, `lightTargetDirection`, `lightTargetPosition`, `lightViewPosition`. Sample point, spot and directional lights in view and world coordinates, including a point shadow projection and live targets. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/light-properties-page.mjs)
- `materialAlphaTest`, `materialColor`, `materialShininess`, `materialEmissive`, `materialOpacity`, `materialSpecular`, `materialSpecularIntensity`, `materialSpecularColor`, `materialSpecularStrength`, `materialReflectivity`, `materialRoughness`, `materialDiffuseRoughness`, `materialMetalness`, `materialNormal`, `materialClearcoat`, `materialClearcoatRoughness`, `materialClearcoatNormal`, `materialRotation`, `materialSheen`, `materialSheenRoughness`, `materialAnisotropy`, `materialIridescence`, `materialIridescenceIOR`, `materialIridescenceThickness`, `materialTransmission`, `materialThickness`, `materialIOR`, `materialAttenuationDistance`, `materialAttenuationColor`, `materialLineScale`, `materialLineDashSize`, `materialLineGapSize`, `materialLineWidth`, `materialLineDashOffset`, `materialPointSize`, `materialDispersion`, `materialRetroreflectivity`, `materialLightMap`, `materialAO`, `materialAnisotropyVector`, `MaterialNode`. Compare live material factors and per-map channels across attachment, replacement, removal and mirrored UVs. Normal comparisons cover authored/derived tangent frames, object-space maps, bump heights and independent clearcoat normals. The reference directly constructs the public MaterialNode class. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/shader-material-values-page.mjs)
- `vertexColor`, `bufferAttribute`, `dynamicBufferAttribute`, `instancedBufferAttribute`, `instancedDynamicBufferAttribute`. Compare named, dynamic and instanced attribute streams across 54 frames per backend, including the fallback for missing vertex colors. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/shader-buffer-attributes-page.mjs)
- `materialEnvIntensity`, `materialEnvRotation`, `materialRefractionRatio`. Compare both scalars and all four matrix columns across eight material and scene states. A constant native radiance cube represents the upstream procedural environment input. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/shader-material-environment.mjs)
- `ReferenceBaseNode`, `ReferenceNode`, `ReferenceElementNode`, `MaterialReferenceNode`, `UserDataNode`, `RendererReferenceNode`, `UniformArrayNode`, `referenceBuffer`. Construct the reference, metadata, renderer, material, indexed-element and uniform-array nodes directly. Two objects share a material as nested properties, textures, three indexed vec4 arrays and other live inputs change over three frames. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/shader-property-bindings-page.mjs)
- `velocity`, `VelocityNode`. Compare moving cameras and objects over twelve temporal poses and two projections, including a live projection override. Both backends sample four pixels from each pose. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/shader-velocity-page.mjs)
- `referenceAttribute`, `ReferenceAttributeNode`. Two objects share a geometry and material while vertex and instance attributes swap, change in place or share a source. The probe also samples mat3 and mat4 columns, explicit input owners and storage attributes. The r187 WebGL storage case rebuilds its fallback material on replacement. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/shader-object-attributes.mjs)
- `BufferAttributeNode`, `VertexColorNode`. Construct the attribute node with vec3 stride and offset, vertex/instance rates and static/dynamic usage. Construct the vertex color node with a secondary color set and compare its missing, live and edited values. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/shader-buffer-attributes-page.mjs)
- `attributeArray`, `StorageBufferNode`. Initialize floating-point storage from vec3 data or vec4 element count. Read back four shader pixels from the allocated storage before and after two WebGPU compute updates and check CPU fallback. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/computed-storage-page.ts)
- `buffer`, `BufferNode`. Read independently indexed vec4 buffers created by the factory and constructor. Both underlying arrays change across three frames with two objects sharing a material. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/e236778aa858cbcf8745d07b5a4bfa48069d92b1/tests/browser/fixtures/shader-property-bindings-page.mjs)
- `TextureNode`, `textureLevel`, `uniformTexture`. Compare 64 positions across seven mip settings, two wraps and independent texture replacement and restoration. The reference constructs TextureNode directly. [PR #1261](https://github.com/danielsimonjr/fourJS/pull/1261) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/8ea81e8ed64271b25136cff04ccf29dd1958dc21/tests/browser/fixtures/bicubic-texture-page.mjs)
- `cubeTexture`, `cubeTextureBase`, `uniformCubeTexture`, `CubeTextureNode`, `reflectVector`, `refractVector`, `reflectView`, `refractView`. Exercise all six patterned cube faces, mip levels and separate or shared bindings. Both camera projections sample front- and back-face reflection and refraction, with independent view-space direction checks. [PR #1261](https://github.com/danielsimonjr/fourJS/pull/1261) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/8ea81e8ed64271b25136cff04ccf29dd1958dc21/tests/browser/fixtures/cube-accessors-page.mjs)
- `morphColor`, `morphReference`. Compare scalar and per-instance blend weights over four geometry poses, including position, normal and RGB/RGBA vertex colors. [PR #1298](https://github.com/danielsimonjr/fourJS/pull/1298) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/6e29efa1adf34f85bb3fe0669c13c7030b3ca9f7/tests/browser/fixtures/shader-morph-page.mjs)
- `TextureSizeNode`. Read mip dimensions through the explicitly constructed texture size node. [PR #1300](https://github.com/danielsimonjr/fourJS/pull/1300) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/0dd8fc21e31ce718819cbdcf39623f5eead3aaba/tests/browser/fixtures/texel-load-page.ts)
- `sampler`, `Texture3DNode`. Construct the public volume texture node and sample its default coordinates. The WebGPU reference also constructs the ordinary sampler explicitly. [PR #1300](https://github.com/danielsimonjr/fourJS/pull/1300) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/0dd8fc21e31ce718819cbdcf39623f5eead3aaba/tests/browser/fixtures/volume-normal-page.mjs)
- `samplerComparison`. Compare depth lookups using a WebGPU comparison sampler and the WebGL2 combined-sampler counterpart. [PR #1300](https://github.com/danielsimonjr/fourJS/pull/1300) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/0dd8fc21e31ce718819cbdcf39623f5eead3aaba/tests/browser/fixtures/depth-compare-page.ts)

## Remaining names by source module

Each entry groups the outstanding public exports by the file that defines them. A class entry tracks the public constructor and its observable behavior. A test of a factory returning an instance can establish that factory’s behavior while leaving the class entry open.

- **Batch.js**. `batch`, `batchColor`, `batchIndirectIndex`.
- **BuiltinNode.js**. `builtin`. Class `BuiltinNode`.
- **ClippingNode.js**. `clipping`, `clippingAlpha`, `hardwareClipping`. Class `ClippingNode`.
- **Instance.js**. `instance`, `instanceColor`, `instancedMesh`.
- **PointUVNode.js**. `pointUV`. Class `PointUVNode`.
- **Skinning.js**. `computeSkinning`, `skinning`.
- **StorageTexture3DNode.js**. `storageTexture3D`. Class `StorageTexture3DNode`.
- **StorageTextureNode.js**. `storageTexture`, `textureStore`. Class `StorageTextureNode`.

## Counting and verification

Use the pinned `three@0.187.0` dev dependency. Enumerate the named and default exports of each JavaScript file under `src/nodes/accessors/`. For each export, match its runtime identity against the exports in `src/Three.js`, `src/Three.WebGPU.js` and `src/Three.TSL.js` from the same installation. For each matched source name, take its published value from that entry point, then search all three published entries for the same value. This second pass finds constructors added by the distribution bundle. Count each public name once across the routes. [Public core barrel](https://github.com/mrdoob/three.js/blob/r187/src/Three.js) · [WebGPU barrel](https://github.com/mrdoob/three.js/blob/r187/src/Three.WebGPU.js) · [TSL barrel](https://github.com/mrdoob/three.js/blob/r187/src/Three.TSL.js)

Reference coverage requires a named upstream operation in a fixture and a comparison with a native result. Chained methods are recorded under the public accessor used by the fixture. For example, a call to `texture(map).level(0)` exercises the `texture` binding and leaves the separately exported `textureLevel` factory open. The 193 accessor names and 178 named math/utility callables have no names in common. Other node directories, entry-point overlaps, overloads and methods on the returned nodes need their own accounting.

Run the following in the checkout with `node --input-type=module` to print the route, source file and public binding for every name.

```js
import { readdirSync } from "node:fs";

const root = new URL("../src/", import.meta.resolve("three"));
const accessors = new URL("nodes/accessors/", root);
const routes = [
  ["three", "Three.js"],
  ["three/tsl", "Three.TSL.js"],
  ["three/webgpu", "Three.WebGPU.js"],
];
const packages = new Map(
  await Promise.all(
    routes.map(async ([route]) => [route, await import(route)]),
  ),
);
const publicValues = new Map();
for (const [route, barrel] of routes) {
  const source = await import(new URL(barrel, root));
  const released = packages.get(route);
  for (const file of readdirSync(accessors)
    .filter((f) => f.endsWith(".js"))
    .sort()) {
    const bindings = new Set(
      Object.values(await import(new URL(file, accessors))),
    );
    for (const [name, value] of Object.entries(source)) {
      if (bindings.has(value) && name in released)
        publicValues.set(released[name], file);
    }
  }
}
for (const [route, entry] of packages) {
  for (const [name, value] of Object.entries(entry)) {
    if (publicValues.has(value))
      console.log(route, publicValues.get(value), name);
  }
}
```
