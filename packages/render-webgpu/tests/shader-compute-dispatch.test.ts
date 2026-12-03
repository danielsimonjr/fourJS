import { expect, it } from "vitest";
import { uint } from "three/tsl";
import {
  ComputeBuiltinNode,
  ComputeNode,
  SubgroupFunctionNode,
} from "three/webgpu";
import {
  MAX_COMPUTE_WORKGROUPS_PER_DIMENSION,
  ShaderComputeBuiltinNode,
  ShaderComputeNode,
  ShaderSubgroupFunctionNode,
} from "../src/shader-compute-dispatch.js";

/**
 * The three classes come from `three/webgpu` for the same reason their
 * #1397a siblings do: `@types/three@0.187.0` re-exports the gpgpu modules
 * through `three/tsl` as type-only entries, so a `new` on the `three/tsl`
 * import fails TypeDoc's project typecheck. At runtime both entries hand
 * back the same class object, and the browser fixture imports all three by
 * name from `three/tsl`, which is where the parity credit is proved.
 */

const BUILTINS = [
  ["numWorkgroups", "uvec3", "num_workgroups", "vec3<u32>"],
  ["workgroupId", "uvec3", "workgroup_id", "vec3<u32>"],
  ["globalId", "uvec3", "global_invocation_id", "vec3<u32>"],
  ["localId", "uvec3", "local_invocation_id", "vec3<u32>"],
  ["subgroupSize", "uint", "subgroup_size", "u32"],
] as const;

it("constructs the builtin class with r187's (name, type) contract", () => {
  const reference = new ComputeBuiltinNode("localId", "uvec3");
  const native = new ShaderComputeBuiltinNode("localId", "uvec3");
  // @types/three types getBuiltinName with the builder parameter the runtime
  // ignores; the builder argument is passed to satisfy that signature.
  expect(native.builtinName).toBe(reference.getBuiltinName(null as never));
  expect(native.nodeType).toBe(reference.nodeType);

  // r187 renames through setBuiltinName and returns the node itself.
  expect(reference.setBuiltinName("workgroupId")).toBe(reference);
  expect(reference.getBuiltinName(null as never)).toBe("workgroupId");
  expect(native.setBuiltinName("workgroupId")).toBe(native);
  expect(native.builtinName).toBe("workgroupId");
});

it("spells each of the five builtins the r187 WGSL builder declares", () => {
  for (const [name, nodeType, attribute, wgslType] of BUILTINS) {
    const native = new ShaderComputeBuiltinNode(name, nodeType);
    expect(native.attribute, name).toBe(attribute);
    expect(native.wgslType, name).toBe(wgslType);
    expect(native.identifier, name).toBe(name);
    expect(native.parameter(), name).toBe(
      `@builtin(${attribute}) ${name}: ${wgslType}`,
    );
    expect(native.requiresSubgroups, name).toBe(name === "subgroupSize");
  }
  // Vector builtins read through their components; the scalar reads bare.
  const localId = new ShaderComputeBuiltinNode("localId", "uvec3");
  expect(localId.component("x")).toBe("localId.x");
  expect(localId.component("y")).toBe("localId.y");
  expect(localId.component("z")).toBe("localId.z");
  const width = new ShaderComputeBuiltinNode("subgroupSize", "uint");
  expect(width.value()).toBe("subgroupSize");
});

it("refuses names and types r187's constructor would store verbatim", () => {
  // r187 validates nothing: an unknown name or a mismatched type is stored
  // as given and only fails when the module compiles. fourJS refuses both at
  // the boundary instead of handing out a kernel that cannot compile.
  expect(
    new ComputeBuiltinNode(
      "gl_WorkgroupSize",
      "uvec3",
    ).getBuiltinName(null as never),
  ).toBe("gl_WorkgroupSize");
  expect(new ComputeBuiltinNode("localId", "float").nodeType).toBe("float");
  expect(
    () => new ShaderComputeBuiltinNode("gl_WorkgroupSize", "uvec3"),
  ).toThrow(/Unknown compute builtin/);
  expect(() => new ShaderComputeBuiltinNode("localId", "float")).toThrow(
    /declared uvec3/,
  );
  expect(() =>
    new ShaderComputeBuiltinNode("localId", "uvec3").setBuiltinName("bogus"),
  ).toThrow(/Unknown compute builtin/);
  expect(() =>
    new ShaderComputeBuiltinNode("localId", "uvec3").setBuiltinName(
      "subgroupSize",
    ),
  ).toThrow(/declared uint/);
});

it("refuses component access on the scalar and bare reads on the vectors", () => {
  const localId = new ShaderComputeBuiltinNode("localId", "uvec3");
  const width = new ShaderComputeBuiltinNode("subgroupSize", "uint");
  expect(() => width.component("x")).toThrow(/is a scalar/);
  expect(() => localId.value()).toThrow(/is a vec3/);
});

it("stores the workgroup size verbatim — the class does not pad", () => {
  const kernel = uint(1);
  // [8, 1, 1] is stored as given.
  const padded = new ComputeNode(kernel, [8, 1, 1]);
  expect(padded.workgroupSize).toEqual([8, 1, 1]);
  expect(new ShaderComputeNode("k;", [8, 1, 1]).workgroupSize).toEqual([
    8, 1, 1,
  ]);
  // [8] stays [8]: the fill-up to three elements belongs to computeKernel.
  expect(new ComputeNode(kernel, [8]).workgroupSize).toEqual([8]);
  expect(new ShaderComputeNode("k;", [8]).workgroupSize).toEqual([8]);
  // A number is stored verbatim too — and cannot reach a @workgroup_size
  // header, which is why the fourJS helper refuses it.
  expect(new ComputeNode(kernel, 8 as never).workgroupSize).toBe(8);
  expect(() => new ShaderComputeNode("k;", 8 as never)).toThrow(
    /must be an array/,
  );
  expect(() => new ShaderComputeNode("k;", [])).toThrow(/1, 2 or 3 elements/);
  expect(() => new ShaderComputeNode("k;", [8, 1, 1, 1])).toThrow(
    /1, 2 or 3 elements/,
  );
  expect(() => new ShaderComputeNode("k;", [0, 1])).toThrow(/positive integer/);
  expect(() => new ShaderComputeNode("k;", [8.5])).toThrow(/positive integer/);
  expect(() => new ShaderComputeNode(8 as never, [8])).toThrow(
    /must be its WGSL statement text/,
  );
});

it("derives the dispatch grid the r187 WebGPU backend derives from a count", () => {
  // The expected column is computed here from the documented rule —
  // ceil(count / product(workgroupSize)), clamped at the device's per-dimension
  // limit — independently of the helper's own code path.
  const cases = [
    { count: 8, size: [8, 1, 1], max: 65535, expected: [1, 1, 1] },
    { count: 16, size: [8, 1, 1], max: 65535, expected: [2, 1, 1] },
    { count: 7, size: [2, 2, 2], max: 65535, expected: [1, 1, 1] },
    { count: 9, size: [8, 1, 1], max: 65535, expected: [2, 1, 1] },
    { count: 65535, size: [1, 1, 1], max: 65535, expected: [65535, 1, 1] },
    { count: 200000, size: [1, 1, 1], max: 65535, expected: [65535, 4, 1] },
  ] as const;
  for (const { count, size, max, expected } of cases) {
    const node = new ShaderComputeNode("k;", size);
    node.count = count;
    expect(
      node.workgroups(max),
      `count ${count} at [${size.join(",")}]`,
    ).toEqual(expected);
  }
  expect(MAX_COMPUTE_WORKGROUPS_PER_DIMENSION).toBe(65535);
});

it("dispatches an array dispatch size verbatim and pads its missing axes", () => {
  // r187 dispatches `d[0], d[1] || 1, d[2] || 1` for an array dispatch size.
  const node = new ShaderComputeNode("k;", [8, 1, 1]);
  node.dispatchSize = [3, 2, 1];
  expect(node.workgroups()).toEqual([3, 2, 1]);
  node.dispatchSize = [3];
  expect(node.workgroups()).toEqual([3, 1, 1]);
  // r187 reads `dispatchSize || count`, so a zero dispatch size falls through
  // to the count — mirrored, not silently dispatched as an empty grid.
  node.count = 8;
  node.dispatchSize = 0;
  expect(node.workgroups()).toEqual([1, 1, 1]);
});

it("refuses to derive a grid from a node that never got a count", () => {
  expect(() => new ShaderComputeNode("k;", [8]).workgroups()).toThrow(
    /needs a count or a dispatch size/,
  );
  expect(() => new ShaderComputeNode("k;", [8]).workgroups(0)).toThrow(
    /positive integer/,
  );
  const node = new ShaderComputeNode("k;", [8]);
  node.count = "8" as never;
  expect(() => node.workgroups()).toThrow(/must be a number or an array/);
  node.count = null;
  node.dispatchSize = [];
  expect(() => node.workgroups()).toThrow(/1, 2 or 3 elements/);
  node.dispatchSize = [1, 1, 1, 1];
  expect(() => node.workgroups()).toThrow(/1, 2 or 3 elements/);
});

it("emits the workgroup-size header the stored dimensions spell", () => {
  expect(new ShaderComputeNode("k;", [8, 1, 1]).workgroupSizeDirective()).toBe(
    "@compute @workgroup_size( 8, 1, 1 )",
  );
  // One stored component stays one component: WGSL's workgroup_size accepts
  // 1–3 values (https://www.w3.org/TR/WGSL/#workgroup-size-attribute), where
  // r187's own header would spell `undefined` for the missing axes.
  expect(new ShaderComputeNode("k;", [8]).workgroupSizeDirective()).toBe(
    "@compute @workgroup_size( 8 )",
  );
  expect(new ShaderComputeNode("k;", [4, 2]).workgroupSizeDirective()).toBe(
    "@compute @workgroup_size( 4, 2 )",
  );
});

it("matches r187's subgroup method constants and constructor identity", () => {
  const aNode = uint(3);
  const reference = new SubgroupFunctionNode(
    SubgroupFunctionNode.SUBGROUP_ADD,
    aNode,
  );
  const native = new ShaderSubgroupFunctionNode("subgroupAdd", "v");
  // @types/three declares only the constructors and constants; the instance
  // fields exist at runtime and the browser fixture asserts them there.
  const fields = (node: SubgroupFunctionNode) =>
    node as unknown as {
      readonly method: string;
      readonly aNode: unknown;
      readonly bNode: unknown;
    };
  expect(native.method).toBe("subgroupAdd");
  expect(native.method).toBe(fields(reference).method);
  expect(native.aNode).toBe("v");
  expect(fields(reference).aNode).toBe(aNode);
  expect(fields(reference).bNode).toBe(null);
  expect(native.bNode).toBe(null);

  // The 25 method constants are r187's, verbatim and in source order.
  const names = [
    "SUBGROUP_ELECT",
    "SUBGROUP_BALLOT",
    "SUBGROUP_ADD",
    "SUBGROUP_INCLUSIVE_ADD",
    "SUBGROUP_EXCLUSIVE_ADD",
    "SUBGROUP_MUL",
    "SUBGROUP_INCLUSIVE_MUL",
    "SUBGROUP_EXCLUSIVE_MUL",
    "SUBGROUP_AND",
    "SUBGROUP_OR",
    "SUBGROUP_XOR",
    "SUBGROUP_MIN",
    "SUBGROUP_MAX",
    "SUBGROUP_ALL",
    "SUBGROUP_ANY",
    "SUBGROUP_BROADCAST_FIRST",
    "QUAD_SWAP_X",
    "QUAD_SWAP_Y",
    "QUAD_SWAP_DIAGONAL",
    "SUBGROUP_BROADCAST",
    "SUBGROUP_SHUFFLE",
    "SUBGROUP_SHUFFLE_XOR",
    "SUBGROUP_SHUFFLE_UP",
    "SUBGROUP_SHUFFLE_DOWN",
    "QUAD_BROADCAST",
  ] as const;
  expect(names).toHaveLength(25);
  for (const name of names)
    expect(ShaderSubgroupFunctionNode[name], name).toBe(
      SubgroupFunctionNode[name],
    );
});

it("emits the subgroup call, its directive, and refuses the rest", () => {
  expect(new ShaderSubgroupFunctionNode("subgroupAdd", "v").wgsl()).toBe(
    "subgroupAdd( v )",
  );
  expect(
    new ShaderSubgroupFunctionNode("subgroupBroadcast", "v", "2").wgsl(),
  ).toBe("subgroupBroadcast( v, 2 )");
  expect(new ShaderSubgroupFunctionNode("subgroupElect").wgsl()).toBe(
    "subgroupElect()",
  );
  expect(new ShaderSubgroupFunctionNode("subgroupAdd", "v").directive).toBe(
    "enable subgroups;",
  );

  // r187 stores a swapped (aNode, method) pair verbatim; fourJS refuses it,
  // because `uint(3)` is not one of the 25 WGSL subgroup function names.
  const aNode = uint(3);
  const WrongSubgroup = SubgroupFunctionNode as unknown as new (
    method: unknown,
    aNode: unknown,
  ) => InstanceType<typeof SubgroupFunctionNode>;
  const swapped = new WrongSubgroup(aNode, "subgroupAdd");
  expect(
    (swapped as unknown as { readonly method: unknown }).method,
  ).toBe(aNode);
  expect(() => new ShaderSubgroupFunctionNode(aNode as never)).toThrow(
    /Unknown subgroup method/,
  );
  expect(
    () => new ShaderSubgroupFunctionNode("subgroupAdd", 3 as never),
  ).toThrow(/must be its WGSL expression text/);
  expect(
    () => new ShaderSubgroupFunctionNode("subgroupAdd", "v", true as never),
  ).toThrow(/must be its WGSL expression text/);
});
