import { expect, it } from "vitest";
import {
  ShaderAtomicFunctionNode,
  ShaderBarrierNode,
  ShaderComputeElement,
  ShaderWorkgroupInfoNode,
  shaderComputeLiteral,
} from "../src/shader-compute-class.js";

// AtomicFunctionNode's method constants in three r187
const ATOMIC_METHODS = [
  ["ATOMIC_LOAD", "atomicLoad"],
  ["ATOMIC_STORE", "atomicStore"],
  ["ATOMIC_ADD", "atomicAdd"],
  ["ATOMIC_SUB", "atomicSub"],
  ["ATOMIC_MAX", "atomicMax"],
  ["ATOMIC_MIN", "atomicMin"],
  ["ATOMIC_AND", "atomicAnd"],
  ["ATOMIC_OR", "atomicOr"],
  ["ATOMIC_XOR", "atomicXor"],
] as const;

it("constructs the atomic class with r187's (method, pointer, value) order", () => {
  for (const [name, method] of ATOMIC_METHODS)
    expect(ShaderAtomicFunctionNode[name], name).toBe(method);

  // The emitted statement is what a kernel splices in: the addressed element is
  // `words[1u]` and the operand is narrowed to the pointer's `u32`.
  const element = new ShaderComputeElement("words", 1, "u32");
  const native = new ShaderAtomicFunctionNode("atomicAdd", element, 5);
  expect(native.method).toBe("atomicAdd");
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
  const native = new ShaderBarrierNode("workgroup");
  expect(native.scope).toBe("workgroup");
  expect(native.isBarrierNode).toBe(true);
  for (const scope of ["workgroup", "storage", "texture"] as const) {
    // r187's statement name is `${scope}Barrier`, which is what `method` reports.
    expect(new ShaderBarrierNode(scope).method).toBe(`${scope}Barrier`);
    expect(new ShaderBarrierNode(scope).toStack()).toBe(`${scope}Barrier();`);
  }
  expect(
    () => new ShaderBarrierNode("subgroup" as unknown as "workgroup"),
  ).toThrow(/Unknown barrier scope/);
});

it("matches r187's workgroup constructor, types and addresses", () => {
  // The expected fields are those of the same WorkgroupInfoNode in r187.
  const native = new ShaderWorkgroupInfoNode("Workgroup", "uint", 4);
  expect(native.scope).toBe("Workgroup");
  expect(native.bufferType).toBe("uint");
  expect(native.bufferCount).toBe(4);
  expect(native.elementType).toBe("uint");
  expect(native.getElementType()).toBe("uint");
  expect(native.getInputType()).toBe("WorkgroupArray");
  expect(native.isWorkgroupInfoNode).toBe(true);
  expect(native.isAtomic).toBe(false);
  // r187's bufferCount defaults to 0.
  expect(new ShaderWorkgroupInfoNode("Workgroup", "uint").bufferCount).toBe(0);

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
  // r187 does not validate the constructor: swapped, the node carries a node
  // object as its `method` and a plain string as its pointer. fourJS refuses
  // the swap at the boundary instead of emitting a module that cannot compile.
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
