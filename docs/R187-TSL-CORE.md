# r187 shader core-node inventory

Three.js r187 publishes **120 distinct top-level names** from 39 of the 42 JavaScript files in `src/nodes/core`. The public bindings comprise 37 classes, 32 functions, 42 node values, eight constants and one namespace. The `three/tsl` route exports 109, and `three/webgpu` exports 46, including 35 shared names. The `three` route contributes zero. These 120 names have no name collisions with the 193 accessor names or the 178 math and utility functions already inventoried. [Pinned source](https://github.com/mrdoob/three.js/tree/r187/src/nodes/core) · [Accessors](R187-TSL-ACCESSORS.md) · [Math and utilities](R187-TSL-MATH-UTILITIES.md)

At [main commit d3439674](https://github.com/danielsimonjr/fourJS/commit/d3439674c4263978ba6f0a228233264e6cf86e17), existing fixtures compare **six** core exports in the scopes below. Published feature branches exercise **15** more. The other **99** require a named comparison. An entry requires an observed native result and a comparison with an operation on the named r187 binding. A type annotation, class registration or use solely in the reference harness does not establish a comparison. Alternate chain spellings and class constructors are tracked independently.

## Reference comparisons

- `attribute` reads a named mesh-normal stream for a node material. The two implementations render the resulting normals. [Fixture](../tests/browser/fixtures/normal-node-material-page.mjs)
- `uniform` supplies live data to repeat draws. The bicubic sampling fixture changes the mip level and reads the resulting pixels. [Fixture](../tests/browser/fixtures/bicubic-texture-page.mjs)
- `instanceIndex` addresses the compute output and drives per-index values. The normalized pixel and storage results compare against the same r187 input. [Fixture](../tests/browser/fixtures/computed-storage-page.ts)
- `anisotropy`, `anisotropyB` and `roughness` supply the strength, bitangent direction and roughness used by the bent normal. The resulting normal is compared on both backends. [Fixture](../tests/browser/fixtures/shader-tangent-frame-page.mjs)
- Pending `varying` interpolates vertex-evaluated skinned normals, tangents and positions. This comparison reads the interpolated fragment output. The same fixture uses `mrt` and `output` to route reference velocity into an attachment. Only that velocity attachment is compared, so neither routing primitive is counted. [PR #1298](https://github.com/danielsimonjr/fourJS/pull/1298) · [Fixture](https://github.com/danielsimonjr/fourJS/blob/50da58ddc1386ddb8fb808a77f45a463c89879d9/tests/browser/fixtures/shader-skinning-page.mjs)
- Pending `invocationLocalIndex` and `invocationSubgroupIndex` supply lane indices in WebGPU workgroup atomics and optional hardware subgroup operations. The fixtures read indices and derived results from GPU storage. [Atomics](https://github.com/danielsimonjr/fourJS/blob/d57fa6ee475f7ab0b6f26db67c02c4b474575ee3/tests/browser/fixtures/compute-atomics-page.mjs) · [Subgroups](https://github.com/danielsimonjr/fourJS/blob/d57fa6ee475f7ab0b6f26db67c02c4b474575ee3/tests/browser/fixtures/compute-subgroups-page.mjs)

- Pending `struct`, `StructNode` and `StructTypeNode` create named and positional records with typed member reads and writes. `array` and `ArrayNode` fetch a record using a changing per-pixel index. `Var`, `VarNode`, `Const`, `ConstNode`, `assign` and `AssignNode` supply an expression snapshot, scalar constant and member assignment. Twelve frames compare all RGBA channels on both backends. A WebGPU compute pass independently writes three structured records, including padded matrix columns and signed and unsigned extremes. [PR #1314](https://github.com/danielsimonjr/fourJS/pull/1314) · [Raster and storage fixture](https://github.com/danielsimonjr/fourJS/blob/c0a75e208d1d6fe573297954223d2afb2feca990/tests/browser/fixtures/shader-struct-cases.mjs)
- Pending `NodeUtils` supplies two nested functions, `getAlignmentFromType` and `getMemoryLengthFromType`. The numeric pairwise layout test checks all 225 ordered field-type combinations, compares the resulting stride against the upstream class and independently verifies field alignment and field extent. [Layout comparisons](https://github.com/danielsimonjr/fourJS/blob/c0a75e208d1d6fe573297954223d2afb2feca990/packages/materials/tests/shader-struct.test.ts)

## Public names by defining module

| Source | Compared on main | Compared in open branches | Awaiting a named comparison |
| --- | --- | --- | --- |
| ArrayNode.js | — | `array`, `ArrayNode` | — |
| AssignNode.js | — | `assign`, `AssignNode` | — |
| AttributeNode.js | `attribute` | — | `AttributeNode` |
| BypassNode.js | — | — | `bypass`, `BypassNode` |
| constants.js | — | — | `defaultBuildStages`, `defaultShaderStages`, `NodeAccess`, `NodeShaderStage`, `NodeType`, `NodeUpdateType`, `shaderStages`, `vectorComponents` |
| ConstNode.js | — | `ConstNode` | — |
| ContextNode.js | — | — | `builtinAOContext`, `builtinGIContext`, `builtinShadowContext`, `context`, `ContextNode`, `label`, `setName`, `uniformFlow` |
| IndexNode.js | `instanceIndex` | `invocationLocalIndex`, `invocationSubgroupIndex` | `drawIndex`, `IndexNode`, `subgroupIndex`, `vertexIndex` |
| InputNode.js | — | — | `InputNode` |
| InspectorNode.js | — | — | `inspect`, `InspectorNode` |
| IsolateNode.js | — | — | `cache`, `isolate`, `IsolateNode` |
| LightingModel.js | — | — | `LightingModel` |
| MRTNode.js | — | — | `getTextureIndex`, `mrt`, `MRTNode` |
| Node.js | — | — | `Node` |
| NodeAttribute.js | — | — | `NodeAttribute` |
| NodeBuilder.js | — | — | `NodeBuilder` |
| NodeCache.js | — | — | `NodeCache` |
| NodeCode.js | — | — | `NodeCode` |
| NodeError.js | — | — | `NodeError` |
| NodeFrame.js | — | — | `NodeFrame` |
| NodeFunctionInput.js | — | — | `NodeFunctionInput` |
| NodeUniform.js | — | — | `NodeUniform` |
| NodeUtils.js | — | `NodeUtils` | — |
| NodeVar.js | — | — | `NodeVar` |
| NodeVarying.js | — | — | `NodeVarying` |
| OutputStructNode.js | — | — | `outputStruct`, `OutputStructNode` |
| OverrideContextNode.js | — | — | `OverrideContextNode`, `overrideNode`, `overrideNodes` |
| ParameterNode.js | — | — | `parameter`, `ParameterNode` |
| PropertyNode.js | `anisotropy`, `anisotropyB`, `roughness` | — | `alphaT`, `ambientOcclusion`, `anisotropyT`, `attenuationColor`, `attenuationDistance`, `clearcoat`, `clearcoatRoughness`, `dashSize`, `diffuseColor`, `diffuseContribution`, `diffuseRoughness`, `dispersion`, `emissive`, `gapSize`, `ior`, `iridescence`, `iridescenceIOR`, `iridescenceThickness`, `metalness`, `output`, `pointWidth`, `property`, `PropertyNode`, `retroreflectivity`, `sheen`, `sheenRoughness`, `shininess`, `specularColor`, `specularColorBlended`, `specularF90`, `thickness`, `transmission`, `varyingProperty` |
| StackNode.js | — | — | `stack`, `StackNode` |
| StackTrace.js | — | — | `StackTrace` |
| StructNode.js | — | `struct`, `StructNode` | — |
| StructTypeNode.js | — | `StructTypeNode` | — |
| SubBuildNode.js | — | — | `subBuild`, `SubBuildNode` |
| TempNode.js | — | — | `TempNode` |
| UniformGroupNode.js | — | — | `frameGroup`, `objectGroup`, `renderGroup`, `sharedUniformGroup`, `uniformGroup`, `UniformGroupNode` |
| UniformNode.js | `uniform` | — | `UniformNode` |
| VarNode.js | — | `Const`, `Var`, `VarNode` | — |
| VaryingNode.js | — | `varying` | `VaryingNode`, `vertexStage` |

## Members and chain syntax

The `NodeUtils` namespace exposes 16 nested functions. The struct layout test exercises two of them in the pending branch (`getAlignmentFromType` and `getMemoryLengthFromType`). The following properties belong to their named namespace or constant object. Each top-level binding remains one entry in the preceding table. The four other constants (`defaultBuildStages`, `defaultShaderStages`, `shaderStages`, `vectorComponents`) are ordered sequences. Their numeric indices are data.

- `NodeAccess` — `READ_ONLY`, `READ_WRITE`, `WRITE_ONLY`.
- `NodeShaderStage` — `FRAGMENT`, `VERTEX`.
- `NodeType` — `BOOLEAN`, `FLOAT`, `INTEGER`, `MATRIX2`, `MATRIX3`, `MATRIX4`, `VECTOR2`, `VECTOR3`, `VECTOR4`.
- `NodeUpdateType` — `FRAME`, `NONE`, `OBJECT`, `RENDER`.
- `NodeUtils` — `arrayBufferToBase64`, `base64ToArrayBuffer`, `getAlignmentFromType`, `getDataFromObject`, `getLengthFromType`, `getMemoryLengthFromType`, `getTextureType`, `getTypeFromLength`, `getTypedArrayFromType`, `getValueFromType`, `getValueType`, `hash`, `hashArray`, `hashString`, `isArrayAsParameter`, `mergeContext`.

The 37 public constructors expose 3,713 non-underscore own prototype properties and 33 non-intrinsic own static properties when all three published entry points are loaded. This is an inventory of property slots, including generated component getters and setters, aliases and registered chain methods. In particular, `Node.prototype` accounts for 3,423 slots, and `NodeBuilder.prototype` accounts for 143. Object fields installed by constructors, methods inherited from another prototype, and private or underscore-prefixed implementation details are outside this reflection count. No aggregate functional coverage percentage has been assigned to these slots. The reproduction prints their names per constructor.

The source defaults in `NodeFunction.js`, `NodeParser.js` and `StructType.js` have no matching top-level package export. The nested function named `NodeUtils.hash` has a separate source identity from the shader math function named `hash`.

## Reproduce the inventory

Run the program in the checkout with `node --input-type=module`. It resolves the pinned `three@0.187.0` installation, matches source values and module namespace objects to the source barrels, then follows published identities across the three package entry points. The second pass captures aliases emitted by the distribution bundle. For each name it prints the source file, routes and any nested properties counted above.

```js
import { readdirSync } from "node:fs";

const root = new URL("../src/", import.meta.resolve("three"));
const directory = new URL("nodes/core/", root);
const routes = [
  ["three", "Three.js"],
  ["three/tsl", "Three.TSL.js"],
  ["three/webgpu", "Three.WebGPU.js"],
];
const owners = new Map(), released = new Map(), rows = new Map();
for (const file of readdirSync(directory).filter((name) => name.endsWith(".js")).sort()) {
  const module = await import(new URL(file, directory));
  for (const value of [module, ...Object.values(module)]) owners.set(value, file);
}
const entries = new Map();
for (const [route, barrel] of routes) {
  const entry = await import(route);
  entries.set(route, entry);
  for (const [name, value] of Object.entries(await import(new URL(barrel, root)))) {
    if (owners.has(value) && Object.hasOwn(entry, name)) released.set(entry[name], owners.get(value));
  }
}
for (const [route, entry] of entries) {
  for (const [name, value] of Object.entries(entry)) {
    if (!released.has(value)) continue;
    if (!rows.has(name)) rows.set(name, { file: released.get(value), value, routes: [] });
    rows.get(name).routes.push(route);
  }
}
const own = (value, excluded = []) => Object.getOwnPropertyNames(value)
  .filter((name) => !name.startsWith("_") && !excluded.includes(name)).sort();
for (const [name, {file, value, routes}] of [...rows].sort(([a], [b]) => a.localeCompare(b))) {
  const nested = {};
  if (typeof value === "function" && /^class\s/.test(String(value))) {
    nested.prototype = own(value.prototype, ["constructor"]);
    nested.static = own(value, ["length", "name", "prototype"]);
  } else if (name === "NodeUtils" || (Object.getPrototypeOf(value) === Object.prototype && !value.isNode)) {
    nested.members = Object.keys(value).sort();
  }
  console.log(JSON.stringify({file, name, routes, ...nested}));
}
```
