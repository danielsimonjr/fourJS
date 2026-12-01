# r187 shader accessor inventory

Three.js r187 exposes **193 public names across 44 accessor source modules**. The `three/tsl` entry point contributes 61 callable exports and 107 node values. The `three/webgpu` entry point contributes 25 node class constructors. Each of the 193 identifies a distinct source binding in this directory. The core `three` entry point contributes zero. [Pinned source](https://github.com/mrdoob/three.js/tree/r187/src/nodes/accessors)

At fourJS main [`45d67998`](https://github.com/danielsimonjr/fourJS/commit/45d67998c51a4562b660f1d035d5e4211307763e), the linked tests exercise **9 of 193** accessor names. Open PRs exercise **15 additional names**. The remaining **169** still need a named reference comparison. These counts track documented behavior, including inputs to larger comparisons. [Math and utility inventory](R187-TSL-MATH-UTILITIES.md)

## Compared on main

The following fixtures compare an accessor operation or its sampled data directly.

- `texture`, `uv`. Automatic and explicit geometry UVs, constant level zero, and zero gradients on serialized node materials. Native and r187 pixel readbacks use the same input texture. [Fixture](../tests/browser/fixtures/three-texture-nodes-page.ts)
- `textureLoad`, `texture3DLoad`, `textureSize`. Integer texel coordinates, 2D array layers, volume slices and reported mip dimensions. The r187 WebGPU volume case uses its populated base level. [Fixture](../tests/browser/fixtures/texel-load-page.ts)
- `storage`. A WebGPU compute pass writes vector elements. The fragment shader indexes the buffer and both renderers read back the result. [Fixture](../tests/browser/fixtures/computed-storage-page.ts)

The following fixtures exercise an accessor as part of a larger comparison. Each result establishes the integrated use described here.

- `instancedArray`. Bitonic sorting reads and rewrites an instanced unsigned-integer array. The fixture compares sorted words and permutation indices. [Fixture](../tests/browser/fixtures/gpu-sort-page.ts)
- `positionLocal`. A translated local-position expression supplies triplanar projection coordinates. Both renderers sample the resulting pattern. [Fixture](../tests/browser/fixtures/triplanar-texture-page.ts)
- `texture3D`. Three samples linearly filtered 3D opacity and radiance fields in a cone gather. The native sampler consumes the same source values and compares the resulting irradiance. [Fixture](../tests/browser/fixtures/voxel-irradiance-reference.mjs)

## In open pull requests

- `positionGeometry`. The clip-position control multiplies an authored position by 0.7. Native and r187 render the resulting coverage and interpolated UV colors. [PR #1231](https://github.com/danielsimonjr/fourJS/pull/1231) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/4905aef99259d29a767ae8601d086b65a790b0f6/tests/browser/fixtures/billboard-shader-page.mjs)
- `textureBicubic`, `textureBicubicLevel`. Cubic sampling across 64 coordinates, seven mip settings and clamp/repeat wrapping. Both backends compare against linear controls. [PR #1235](https://github.com/danielsimonjr/fourJS/pull/1235) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/41e11ef3ce344f4fa35dd6a1f726a14ea1882ba2/tests/browser/fixtures/bicubic-texture-page.mjs)
- `uniformArray`. Dynamic indexing and two uploads across 16 scalar, vector and matrix element types on WebGL2 and WebGPU. [PR #1236](https://github.com/danielsimonjr/fourJS/pull/1236) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/16f11547aa65e11b600272078ff1da0a39d3571b/tests/browser/fixtures/uniform-array-page.mjs)
- `TBNViewMatrix`, `bentNormalView`, `parallaxDirection`, `parallaxUV`, `tangentViewFrame`, `bitangentViewFrame`. Tangent and bitangent outputs, tangent-basis matrix, displaced coordinates and bent normals on ordinary, mirrored, collapsed and authored-tangent geometry. [PR #1239](https://github.com/danielsimonjr/fourJS/pull/1239) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/c4d49ae7b8cee711020366d910512f0fc8ae9c2e/tests/browser/fixtures/shader-tangent-frame-page.mjs)
- `reference`, `userData`, `materialReference`, `rendererReference`. Property values and textures change across three draws per backend. Shared materials read object-specific bindings. [PR #1241](https://github.com/danielsimonjr/fourJS/pull/1241) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/ffbc3058c114cecc6eac762a8749932fcd4d76c4/tests/browser/fixtures/shader-property-bindings-page.mjs)
- `texture3DLevel`. A volume lookup at explicit level zero. The same PR compares default 3D coordinates, filtered volume normals at the center and at boundaries, and a 2D texture blur method. [PR #1243](https://github.com/danielsimonjr/fourJS/pull/1243) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/10ff58b4fb42c54bb1812f521d478ae859fb016b/tests/browser/fixtures/volume-normal-page.mjs)

## Remaining names by source module

Each entry groups the outstanding public exports by the file that defines them. A class entry tracks the public constructor and its observable behavior. A test of a factory returning an instance can establish that factory’s behavior while leaving the class entry open.

- **Arrays.js**. `attributeArray`.
- **Batch.js**. `batch`, `batchColor`, `batchIndirectIndex`.
- **Bitangent.js**. `bitangentGeometry`, `bitangentLocal`, `bitangentView`, `bitangentWorld`.
- **BufferAttributeNode.js**. `bufferAttribute`, `dynamicBufferAttribute`, `instancedBufferAttribute`, `instancedDynamicBufferAttribute`. Class `BufferAttributeNode`.
- **BufferNode.js**. `buffer`. Class `BufferNode`.
- **BuiltinNode.js**. `builtin`. Class `BuiltinNode`.
- **Camera.js**. `cameraFar`, `cameraIndex`, `cameraNear`, `cameraNormalMatrix`, `cameraPosition`, `cameraProjectionMatrix`, `cameraProjectionMatrixInverse`, `cameraViewMatrix`, `cameraViewport`, `cameraWorldMatrix`.
- **ClippingNode.js**. `clipping`, `clippingAlpha`, `hardwareClipping`. Class `ClippingNode`.
- **CubeTextureNode.js**. `cubeTexture`, `cubeTextureBase`, `uniformCubeTexture`. Class `CubeTextureNode`.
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
- **ReflectVector.js**. `reflectVector`, `reflectView`, `refractVector`, `refractView`.
- **RendererReferenceNode.js**. Class `RendererReferenceNode`.
- **SceneProperties.js**. `backgroundBlurriness`, `backgroundIntensity`, `backgroundRotation`.
- **Skinning.js**. `computeSkinning`, `skinning`.
- **StorageBufferNode.js**. Class `StorageBufferNode`.
- **StorageTexture3DNode.js**. `storageTexture3D`. Class `StorageTexture3DNode`.
- **StorageTextureNode.js**. `storageTexture`, `textureStore`. Class `StorageTextureNode`.
- **Tangent.js**. `tangentGeometry`, `tangentLocal`, `tangentView`, `tangentWorld`.
- **Texture3DNode.js**. Class `Texture3DNode`.
- **TextureNode.js**. `sampler`, `samplerComparison`, `textureLevel`, `uniformTexture`. Class `TextureNode`.
- **TextureSizeNode.js**. Class `TextureSizeNode`.
- **UniformArrayNode.js**. Class `UniformArrayNode`.
- **UserDataNode.js**. Class `UserDataNode`.
- **VelocityNode.js**. `velocity`. Class `VelocityNode`.
- **VertexColorNode.js**. `vertexColor`. Class `VertexColorNode`.

## Counting and verification

Use the pinned `three@0.187.0` dev dependency. Enumerate the named and default exports of each JavaScript file under `src/nodes/accessors/`. For each export, match its runtime identity against the exports in `src/Three.js`, `src/Three.WebGPU.js` and `src/Three.TSL.js` from the same installation. Confirm the matching public names exist in the corresponding package entry points. This recovers the public names of default-exported classes. Count each public name once across the three routes. [Public core barrel](https://github.com/mrdoob/three.js/blob/r187/src/Three.js) · [WebGPU barrel](https://github.com/mrdoob/three.js/blob/r187/src/Three.WebGPU.js) · [TSL barrel](https://github.com/mrdoob/three.js/blob/r187/src/Three.TSL.js)

Reference coverage requires a named upstream operation in a fixture and a comparison with a native result. Chained methods are recorded under the public accessor used by the fixture. For example, a call to `texture(map).level(0)` exercises the `texture` binding and leaves the separately exported `textureLevel` factory open. The 193 accessor names and 178 named math/utility callables have no names in common. Other node directories, entry-point overlaps, overloads and methods on the returned nodes need their own accounting.
