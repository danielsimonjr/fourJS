# r187 shader accessor inventory

Three.js r187 exposes **193 public names across 44 accessor source modules**. The published `three/tsl` entry point exposes all 193 names, comprising 61 callable functions, 107 node values and 25 node class constructors. The published `three/webgpu` entry point re-exports those same 25 constructors. Each of the 193 identifies a distinct source binding in this directory. The core `three` entry point contributes zero. [Pinned source](https://github.com/mrdoob/three.js/tree/r187/src/nodes/accessors)

The inventory links reference comparisons for **45 of 193** accessor names. The fixtures in the first section cover 22 names, including eleven image, cube texture and direction accessors. The separately pinned pull requests cover 23 additional names. The remaining **148** need a named reference comparison. Counts include inputs exercised within larger comparisons. [Math and utility inventory](R187-TSL-MATH-UTILITIES.md)

## Compared by native fixtures

The following fixtures compare an accessor operation or its sampled data directly.

- `texture`, `uv`. Automatic and explicit geometry UVs, constant level zero, and zero gradients on serialized node materials. Native and r187 pixel readbacks use the same input texture. [Fixture](../tests/browser/fixtures/three-texture-nodes-page.ts)
- `textureLoad`, `texture3DLoad`, `textureSize`. Integer texel coordinates, 2D array layers, volume slices and reported mip dimensions. The r187 WebGPU volume case uses its populated base level. [Fixture](../tests/browser/fixtures/texel-load-page.ts)
- `storage`. A WebGPU compute pass writes vector elements. The fragment shader indexes the buffer and both renderers read back the result. [Fixture](../tests/browser/fixtures/computed-storage-page.ts)

The following fixtures exercise an accessor as part of a larger comparison. Each result establishes the integrated use described here.

- `instancedArray`. Bitonic sorting reads and rewrites an instanced unsigned-integer array. The fixture compares sorted words and permutation indices. [Fixture](../tests/browser/fixtures/gpu-sort-page.ts)
- `positionLocal`. A translated local-position expression supplies triplanar projection coordinates. Both renderers sample the resulting pattern. [Fixture](../tests/browser/fixtures/triplanar-texture-page.ts)
- `texture3D`. Three samples linearly filtered 3D opacity and radiance fields in a cone gather. The native sampler consumes the same source values and compares the resulting irradiance. [Fixture](../tests/browser/fixtures/voxel-irradiance-reference.mjs)

Additional merged comparisons cover these named operations.

- `textureBicubic`, `textureBicubicLevel`. Cubic sampling across 64 coordinates, seven mip settings and clamp/repeat wrapping. Both backends compare against linear controls. [bicubic-texture-page.mjs](../tests/browser/fixtures/bicubic-texture-page.mjs)

- `cubeTexture`, `cubeTextureBase`, `uniformCubeTexture`, `CubeTextureNode`. All six patterned faces, explicit levels and fragment mip bias are compared by pixel on both GPU backends. A cloned accessor follows the original texture binding after replacement. Two independent uniform bindings start with the same cube and only one changes. The default reflection and refraction mappings run with perspective and orthographic cameras on front and back faces. [Cube accessor fixture](../tests/browser/fixtures/cube-accessors-page.mjs)
- `reflectVector`, `refractVector`, `reflectView`, `refractView`. The same fixture encodes the world-space and view-space directions in RGB, including a rotated perspective camera and nonuniform model scale. [Cube accessor fixture](../tests/browser/fixtures/cube-accessors-page.mjs)

- `textureLevel`, `TextureNode`, `uniformTexture`. The constructor and explicit-level factory sample 64 image coordinates across seven integer and fractional mip levels with clamp and repeat wrapping. Two uniforms initially share one image, then the second binding changes and restores while the first continues sampling its original image. [2D accessor fixture](../tests/browser/fixtures/bicubic-texture-page.mjs)

## Additional pinned comparisons

- `positionGeometry`. The clip-position control multiplies an authored position by 0.7. Native and r187 render the resulting coverage and interpolated UV colors. [PR #1231](https://github.com/danielsimonjr/fourJS/pull/1231) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/4905aef99259d29a767ae8601d086b65a790b0f6/tests/browser/fixtures/billboard-shader-page.mjs)
- `uniformArray`. Dynamic indexing and two uploads across 16 scalar, vector and matrix element types on WebGL2 and WebGPU. [PR #1236](https://github.com/danielsimonjr/fourJS/pull/1236) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/16f11547aa65e11b600272078ff1da0a39d3571b/tests/browser/fixtures/uniform-array-page.mjs)
- `TBNViewMatrix`, `bentNormalView`, `parallaxDirection`, `parallaxUV`, `tangentViewFrame`, `bitangentViewFrame`. Tangent and bitangent outputs, tangent-basis matrix, displaced coordinates and bent normals on ordinary, mirrored, collapsed and authored-tangent geometry. [PR #1239](https://github.com/danielsimonjr/fourJS/pull/1239) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/23654cc86323e88834eda1cf7f4b2d321015ada4/tests/browser/fixtures/shader-tangent-frame-page.mjs)
- `reference`, `userData`, `materialReference`, `rendererReference`. Property values and textures change across three draws per backend. Shared materials read object-specific bindings. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/9082168f545a7a8bf3ad447aabb32238cc939df2/tests/browser/fixtures/shader-property-bindings-page.mjs)
- `texture3DLevel`. A volume lookup at explicit level zero. The same PR compares default 3D coordinates, filtered volume normals at the center and at boundaries, and a 2D texture blur method. [PR #1243](https://github.com/danielsimonjr/fourJS/pull/1243) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/10ff58b4fb42c54bb1812f521d478ae859fb016b/tests/browser/fixtures/volume-normal-page.mjs)
- `cameraFar`, `cameraIndex`, `cameraNear`, `cameraNormalMatrix`, `cameraPosition`, `cameraProjectionMatrix`, `cameraProjectionMatrixInverse`, `cameraViewMatrix`, `cameraViewport`, `cameraWorldMatrix`. Compare live camera matrix columns, position, clipping planes, physical viewport and view index with a moving perspective camera, an orthographic camera and an array of two views. [PR #1248](https://github.com/danielsimonjr/fourJS/pull/1248) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/b790b5d0d7338914ac9beef2eb0b7293a4286e41/tests/browser/fixtures/camera-shader-page.mjs)

## Remaining names by source module

Each entry groups the outstanding public exports by the file that defines them. A class entry tracks the public constructor and its observable behavior. A test of a factory returning an instance can establish that factory’s behavior while leaving the class entry open.

- **Arrays.js**. `attributeArray`.
- **Batch.js**. `batch`, `batchColor`, `batchIndirectIndex`.
- **Bitangent.js**. `bitangentGeometry`, `bitangentLocal`, `bitangentView`, `bitangentWorld`.
- **BufferAttributeNode.js**. `bufferAttribute`, `dynamicBufferAttribute`, `instancedBufferAttribute`, `instancedDynamicBufferAttribute`. Class `BufferAttributeNode`.
- **BufferNode.js**. `buffer`. Class `BufferNode`.
- **BuiltinNode.js**. `builtin`. Class `BuiltinNode`.
- **ClippingNode.js**. `clipping`, `clippingAlpha`, `hardwareClipping`. Class `ClippingNode`.
- **Instance.js**. `instance`, `instanceColor`, `instancedMesh`.
- **Lights.js**. `lightPosition`, `lightProjectionUV`, `lightShadowMatrix`, `lightTargetDirection`, `lightTargetPosition`, `lightViewPosition`.
- **MaterialNode.js**. `materialAO`, `materialAlphaTest`, `materialAnisotropy`, `materialAnisotropyVector`, `materialAttenuationColor`, `materialAttenuationDistance`, `materialClearcoat`, `materialClearcoatNormal`, `materialClearcoatRoughness`, `materialColor`, `materialDiffuseRoughness`, `materialDispersion`, `materialEmissive`, `materialIOR`, `materialIridescence`, `materialIridescenceIOR`, `materialIridescenceThickness`, `materialLightMap`, `materialLineDashOffset`, `materialLineDashSize`, `materialLineGapSize`, `materialLineScale`, `materialLineWidth`, `materialMetalness`, `materialNormal`, `materialOpacity`, `materialPointSize`, `materialReflectivity`, `materialRetroreflectivity`, `materialRotation`, `materialRoughness`, `materialSheen`, `materialSheenRoughness`, `materialShininess`, `materialSpecular`, `materialSpecularColor`, `materialSpecularIntensity`, `materialSpecularStrength`, `materialThickness`, `materialTransmission`. Class `MaterialNode`.
- **MaterialProperties.js**. `materialEnvIntensity`, `materialEnvRotation`, `materialRefractionRatio`.
- **MaterialReferenceNode.js**. Class `MaterialReferenceNode`.
- **ModelNode.js**. `highpModelNormalViewMatrix`, `highpModelViewMatrix`, `mediumpModelViewMatrix`, `modelDirection`, `modelNormalMatrix`, `modelPosition`, `modelRadius`, `modelScale`, `modelViewMatrix`, `modelViewPosition`, `modelWorldMatrix`, `modelWorldMatrixInverse`. Class `ModelNode`.
- **ModelViewProjectionNode.js**. `modelViewProjection`.
- **Morph.js**. `morphColor`, `morphReference`.
- **Normal.js**. `clearcoatNormalView`, `normalFlat`, `normalGeometry`, `normalLocal`, `normalView`, `normalViewGeometry`, `normalWorld`, `normalWorldGeometry`, `transformNormal`, `transformNormalToView`.
- **Object3DNode.js**. `objectDirection`, `objectPosition`, `objectRadius`, `objectScale`, `objectViewPosition`, `objectWorldMatrix`. Class `Object3DNode`.
- **PointUVNode.js**. `pointUV`. Class `PointUVNode`.
- **Position.js**. `clipSpace`, `positionPrevious`, `positionView`, `positionViewDirection`, `positionWorld`, `positionWorldDirection`.
- **ReferenceAttributeNode.js**. `referenceAttribute`. Class `ReferenceAttributeNode`.
- **ReferenceBaseNode.js**. Class `ReferenceBaseNode`.
- **ReferenceElementNode.js**. Class `ReferenceElementNode`.
- **ReferenceNode.js**. `referenceBuffer`. Class `ReferenceNode`.
- **RendererReferenceNode.js**. Class `RendererReferenceNode`.
- **SceneProperties.js**. `backgroundBlurriness`, `backgroundIntensity`, `backgroundRotation`.
- **Skinning.js**. `computeSkinning`, `skinning`.
- **StorageBufferNode.js**. Class `StorageBufferNode`.
- **StorageTexture3DNode.js**. `storageTexture3D`. Class `StorageTexture3DNode`.
- **StorageTextureNode.js**. `storageTexture`, `textureStore`. Class `StorageTextureNode`.
- **Tangent.js**. `tangentGeometry`, `tangentLocal`, `tangentView`, `tangentWorld`.
- **Texture3DNode.js**. Class `Texture3DNode`.
- **TextureNode.js**. `sampler`, `samplerComparison`.
- **TextureSizeNode.js**. Class `TextureSizeNode`.
- **UniformArrayNode.js**. Class `UniformArrayNode`.
- **UserDataNode.js**. Class `UserDataNode`.
- **VelocityNode.js**. `velocity`. Class `VelocityNode`.
- **VertexColorNode.js**. `vertexColor`. Class `VertexColorNode`.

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
