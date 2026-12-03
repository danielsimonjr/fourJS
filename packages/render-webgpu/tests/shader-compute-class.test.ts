import { expect, it } from "vitest";
import { storage, uint } from "three/tsl";
import {
  AtomicFunctionNode,
  BarrierNode,
  StorageBufferAttribute,
  WorkgroupInfoNode,
} from "three/webgpu";
import {
  ShaderAtomicFunctionNode,
  ShaderBarrierNode,
  ShaderComputeElement,
  ShaderWorkgroupInfoNode,
  shaderComputeLiteral,
} from "../src/shader-compute-class.js";

/**
 * The three classes and `StorageBufferAttribute` come from `three/webgpu`
 * because `@types/three@0.187.0` re-exports `nodes/gpgpu/AtomicFunctionNode.js`
 * from `three/tsl` through `export *` and that module declares the class as a
 * type with no exported value, so the type-only entry cannot be called and
 * TypeDoc's project-wide typecheck fails on it. At runtime both entries hand
 * back the same class object, and the browser fixture imports all three by name
 * from `three/tsl`, which is where the parity credit is proved.
 */

const ATOMIC_METHODS = [
  "ATOMIC_LOAD",
  "ATOMIC_STORE",
  "ATOMIC_ADD",
  "ATOMIC_SUB",
  "ATOMIC_MAX",
  "ATOMIC_MIN",
  "ATOMIC_AND",
  "ATOMIC_OR",
  "ATOMIC_XOR",
] as const;

it("constructs the atomic class with r187's (method, pointer, value) order", () => {
  const cells = storage(
    new StorageBufferAttribute(new Uint32Array(3), 1),
    "uint",
    3,
  ).toAtomic();
  const pointer = cells.element(uint(1));
  const value = uint(5);
  const node = new AtomicFunctionNode("atomicAdd", pointer, value);
  // r187 carries the method string and both operands by identity, and exposes
  // the nine method constants this emitter reproduces verbatim.
  expect(node.method).toBe("atomicAdd");
  expect(node.pointerNode).toBe(pointer);
  expect(node.valueNode).toBe(value);
  for (const method of ATOMIC_METHODS)
    expect(ShaderAtomicFunctionNode[method], method).toBe(
      AtomicFunctionNode[method],
    );

  // The emitted statement is what a kernel splices in: the addressed element is
  // `words[1u]` and the operand is narrowed to the pointer's `u32`.
  const element = new ShaderComputeElement("words", 1, "u32");
  const native = new ShaderAtomicFunctionNode("atomicAdd", element, 5);
  expect(native.method).toBe(node.method);
  expect(native.getInputType()).toBe("u32");
  expect(native.toStack()).toBe("atomicAdd(&words[1u], 5u);");
  expect(element.pointer).toBe("&words[1u]");
});

it("narrows each atomic operand to the pointer type and rejects the rest", () => {
  const cases = [
    ["atomicMax", "words", 2, "u32", 7, "atomicMax(&words[2u], 7u);"],
    ["atomicSub", "words", 0, "i32", -9, "atomicSub(&words[0u], -9);"],
  ] as const;
  for (const [method, name, index, type, operand, expected] of cases)
    expect(
      new ShaderAtomicFunctionNode(
        method,
        new ShaderComputeElement(name, index, type),
        operand,
      ).toStack(),
    ).toBe(expected);

  const load = new ShaderAtomicFunctionNode(
    "atomicLoad",
    new ShaderComputeElement("words", 0, "u32"),
  );
  expect(load.toStack()).toBe("atomicLoad(&words[0u]);");
  expect(
    () => new ShaderAtomicFunctionNode("atomicLoad", load.pointerNode, 1),
  ).toThrow(/atomicLoad takes no operand/);
  expect(
    () => new ShaderAtomicFunctionNode("atomicAdd", load.pointerNode),
  ).toThrow(/atomicAdd needs an operand/);
  expect(
    () => new ShaderAtomicFunctionNode("atomicExchange", load.pointerNode, 1),
  ).toThrow(/Unknown atomic method "atomicExchange"/);
  expect(() => shaderComputeLiteral(-1, "u32")).toThrow(/0\.\.4294967295/);
  expect(() => shaderComputeLiteral(1.5, "u32")).toThrow(/0\.\.4294967295/);
  expect(() => shaderComputeLiteral(1.5, "i32")).toThrow(/-2147483648/);
  expect(() => shaderComputeLiteral(Number.NaN, "f32")).toThrow(/finite/);
  expect(shaderComputeLiteral(3, "f32")).toBe("3.0");
});

it("rejects an element a kernel could not declare or address", () => {
  expect(() => new ShaderComputeElement("1words", 0, "u32")).toThrow(
    /WGSL identifier/,
  );
  // `shared` is a reserved WGSL keyword: a declaration called `shared` compiles
  // and then reads back zeros, so the emitter refuses it outright.
  expect(() => new ShaderComputeElement("shared", 0, "u32")).toThrow(
    /WGSL identifier/,
  );
  expect(() => new ShaderComputeElement("words", -1, "u32")).toThrow(
    /non-negative integer/,
  );
  expect(() => new ShaderComputeElement("words", "2x", "u32")).toThrow(
    /WGSL identifier/,
  );
  expect(
    () => new ShaderComputeElement("words", 0, "bool" as unknown as "u32"),
  ).toThrow(/Unknown compute element type/);
});

it("matches r187's barrier scope, brand and statement spelling", () => {
  const reference = new BarrierNode("workgroup");
  const native = new ShaderBarrierNode("workgroup");
  expect(native.scope).toBe(reference.scope);
  expect(native.isBarrierNode).toBe(reference.isBarrierNode);
  for (const scope of ["workgroup", "storage", "texture"] as const) {
    // r187's statement name is `${scope}Barrier`, which is what `method` reports.
    expect(new ShaderBarrierNode(scope).method).toBe(
      new BarrierNode(scope).scope + "Barrier",
    );
    expect(new ShaderBarrierNode(scope).toStack()).toBe(`${scope}Barrier();`);
  }
  expect(
    () => new ShaderBarrierNode("subgroup" as unknown as "workgroup"),
  ).toThrow(/Unknown barrier scope/);
});

it("matches r187's workgroup constructor, types and addresses", () => {
  const reference = new WorkgroupInfoNode("Workgroup", "uint", 4);
  const native = new ShaderWorkgroupInfoNode("Workgroup", "uint", 4);
  expect(native.scope).toBe(reference.scope);
  expect(native.bufferType).toBe(reference.bufferType);
  expect(native.bufferCount).toBe(reference.bufferCount);
  expect(native.elementType).toBe(reference.elementType);
  expect(native.getElementType()).toBe(reference.elementType);
  expect(native.getInputType()).toBe("WorkgroupArray");
  expect(native.isWorkgroupInfoNode).toBe(reference.isWorkgroupInfoNode);
  expect(native.isAtomic).toBe(reference.isAtomic);
  // r187's bufferCount defaults to 0.
  expect(new ShaderWorkgroupInfoNode("Workgroup", "uint").bufferCount).toBe(
    new WorkgroupInfoNode("Workgroup", "uint").bufferCount,
  );

  expect(native.setName("lanes")).toBe(native);
  expect(native.declaration()).toBe("var<workgroup> lanes: array<u32, 4>;");
  expect(native.element(3).wgsl).toBe("lanes[3u]");
  expect(native.element(3).pointer).toBe("&lanes[3u]");
  expect(native.element("lane").wgsl).toBe("lanes[lane]");
  expect(native.element(0)).toBeInstanceOf(ShaderComputeElement);

  for (const [type, declaration] of [
    ["int", "var<workgroup> w: array<i32, 2>;"],
    ["float", "var<workgroup> w: array<f32, 2>;"],
  ] as const) {
    const buffer = new ShaderWorkgroupInfoNode("Workgroup", type, 2);
    expect(buffer.setName("w").declaration()).toBe(declaration);
  }
  const counters = new ShaderWorkgroupInfoNode("Workgroup", "uint", 1);
  counters.setName("tally");
  expect(counters.toAtomic()).toBe(counters);
  expect(counters.isAtomic).toBe(true);
  expect(counters.declaration()).toBe(
    "var<workgroup> tally: array<atomic<u32>, 1>;",
  );
});

it("rejects a workgroup buffer the language would refuse", () => {
  const make = () => new ShaderWorkgroupInfoNode("Workgroup", "uint", 2);
  expect(() => new ShaderWorkgroupInfoNode("workgroup", "uint", 1)).toThrow(
    /scope 'Workgroup'/,
  );
  expect(() => new ShaderWorkgroupInfoNode("Workgroup", "u32", 1)).toThrow(
    /Unknown workgroup buffer type/,
  );
  expect(() => new ShaderWorkgroupInfoNode("Workgroup", "uint", -1)).toThrow(
    /non-negative integer/,
  );
  expect(() => make().declaration()).toThrow(/needs a name/);
  expect(() => make().element(0)).toThrow(/needs a name/);
  expect(() => make().setName("2fast")).toThrow(/WGSL identifier/);
  expect(() => make().setName("shared")).toThrow(/WGSL identifier/);
  expect(() => make().setName("w").element(2)).toThrow(/index 2 is outside it/);
  expect(() =>
    new ShaderWorkgroupInfoNode("Workgroup", "float", 1)
      .setName("r")
      .toAtomic(),
  ).toThrow(/no atomic<f32>/);
});

// ---------------------------------------------------------------------------
// Challenger additions (#1397a): adversarial rows against the emitters. The
// WGSL facts these assert were verified against the same SwiftShader/Dawn
// stack the `webgpu` project runs in CI, via device.createShaderModule
// compilation errors.
// ---------------------------------------------------------------------------

it("refuses an argument order that swaps the method and the pointer", () => {
  const cells = storage(
    new StorageBufferAttribute(new Uint32Array(3), 1),
    "uint",
    3,
  ).toAtomic();
  const elementNode = cells.element(uint(1));
  // r187 does not validate the constructor: swapped, the node carries a node
  // object as its `method` and a plain string as its pointer. fourJS refuses
  // the swap at the boundary instead of emitting a module that cannot compile.
  const WrongAtomic = AtomicFunctionNode as unknown as new (
    method: unknown,
    pointer: unknown,
    value: unknown,
  ) => InstanceType<typeof AtomicFunctionNode>;
  const swapped = new WrongAtomic(elementNode, "atomicAdd", uint(5));
  expect(swapped.method).toBe(elementNode);
  expect(
    () =>
      new ShaderAtomicFunctionNode(
        new ShaderComputeElement("words", 1, "u32") as unknown as string,
        "atomicAdd" as unknown as ShaderComputeElement,
        5,
      ),
  ).toThrow(/Unknown atomic method/);
});

it("refuses the workgroupArray argument order (type, count) without the scope", () => {
  // `workgroupArray(type, count)` is r187's *function*; the class constructor
  // takes (scope, bufferType, bufferCount). Calling the class with the
  // function's argument order must not quietly name the buffer "uint" —
  // r187 stores whatever it is handed verbatim.
  const WrongWorkgroup = WorkgroupInfoNode as unknown as new (
    scope: string,
    bufferCount: number,
  ) => InstanceType<typeof WorkgroupInfoNode>;
  expect(new WrongWorkgroup("uint", 4).scope).toBe("uint");
  expect(
    () => new ShaderWorkgroupInfoNode("uint", 4 as unknown as string),
  ).toThrow(/scope 'Workgroup'/);
});

it("refuses WGSL reserved words beyond shared", () => {
  // Dawn's WGSL parser rejects each of these as a reserved keyword
  // ("'class' is a reserved keyword", verified on the SwiftShader stack CI
  // runs), so an emitter that accepts them hands out a module that cannot
  // compile — the exact outcome the module contract promises never to emit.
  for (const word of [
    "class",
    "namespace",
    "type",
    "typedef",
    "union",
    "NULL",
    "Self",
    "static",
    "virtual",
  ]) {
    expect(
      () => new ShaderWorkgroupInfoNode("Workgroup", "uint", 1).setName(word),
      word,
    ).toThrow(/WGSL identifier/);
    expect(() => new ShaderComputeElement(word, 0, "u32"), word).toThrow(
      /WGSL identifier/,
    );
  }
});

it("refuses integer literals outside the element type's range", () => {
  // WGSL refuses 4294967296u and i32 literals past ±2**31 ("value cannot be
  // represented as 'u32'/'i32'", verified on the CI stack); the literal
  // formatter must not hand a kernel a snippet the language refuses.
  expect(() => shaderComputeLiteral(4294967296, "u32")).toThrow(RangeError);
  expect(() => shaderComputeLiteral(2147483648, "i32")).toThrow(RangeError);
  expect(() => shaderComputeLiteral(-2147483649, "i32")).toThrow(RangeError);
  expect(shaderComputeLiteral(4294967295, "u32")).toBe("4294967295u");
  expect(shaderComputeLiteral(-2147483648, "i32")).toBe("-2147483648");
});

it("pins r187 BarrierNode GLSL emission as a comment on the WebGL backend", () => {
  const flow: string[] = [];
  const node = new BarrierNode("workgroup");
  const builder = {
    shaderStage: "compute",
    renderer: { backend: { isWebGLBackend: true as const } },
    allowEarlyReturns: false,
    allowGlobalVariables: false,
    addFlowCode(code: string) {
      flow.push(code);
    },
    addLineFlowCode() {},
  };
  node.generate(builder as never);
  expect(flow.join("")).toContain("// workgroupBarrier()");

  const storageFlow: string[] = [];
  new BarrierNode("storage").generate({
    ...builder,
    addFlowCode(code: string) {
      storageFlow.push(code);
    },
  } as never);
  expect(storageFlow.join("")).toContain("// storageBarrier()");
});

it("refuses atomic calls on f32 pointers — WGSL atomics are i32/u32 only", () => {
  // WGSL: "no matching call to 'atomicAdd(...)'" — 'T' is 'i32' or 'u32',
  // verified on the CI stack. The workgroup emitter already refuses
  // atomic<f32> in toAtomic(); the atomic emitter must refuse it too, or it
  // hands out a snippet that cannot compile.
  const weights = new ShaderComputeElement("weights", 3, "f32");
  expect(() => new ShaderAtomicFunctionNode("atomicAdd", weights, 0.5)).toThrow(
    /atomic/,
  );
  expect(() => new ShaderAtomicFunctionNode("atomicStore", weights, 2)).toThrow(
    /atomic/,
  );
  expect(() => new ShaderAtomicFunctionNode("atomicLoad", weights)).toThrow(
    /atomic/,
  );
});
