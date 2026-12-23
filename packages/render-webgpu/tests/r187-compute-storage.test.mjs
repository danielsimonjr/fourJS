import { expect, it } from "vitest";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import {
  ShaderAtomicFunctionNode,
  ShaderComputeStorageNode,
} from "../src/shader-compute-class.js";
import { createComputeBuffer, WgpuComputeCache } from "../src/wgpu-compute.js";

// Compare the WGSL and binding layouts offline. A recording device has no shader execution.
const compact = (text) => text.replace(/\s+/g, "");
it("keeps storage access, scalar atomics and native dispatch layouts in sync with the r187 kernel", () => {
  const counter = new ShaderComputeStorageNode("counts", "uint");
  const stream = new ShaderComputeStorageNode("inputs", "uint");
  expect(counter.access).toBe("readWrite");
  expect(stream.toReadOnly().access).toBe("readOnly");
  expect(counter.toAtomic().isAtomic).toBe(true);

  // Parts of the WGSL that r187 generates for a kernel that adds inputs[2] to
  // the atomic counts[1]. r187 wraps each storage array in a single-field
  // struct, which is unwrapped here.
  const code = [
    "@binding(0) @group(0) var<storage, read_write> counts: array<atomic<u32>>;",
    "@binding(1) @group(0) var<storage, read> inputs: array<u32>;",
    "atomicAdd(&counts[1u], inputs[2u]);",
  ].map(compact);

  const gpu = createRecordingGpu();
  const cache = new WgpuComputeCache(gpu.device);
  const first = createComputeBuffer(gpu.device, { size: 32 });
  const second = createComputeBuffer(gpu.device, { size: 32 });
  try {
    const output = counter.bind(0, first);
    const input = stream.bind(1, second);
    const add = new ShaderAtomicFunctionNode(
      "atomicAdd",
      counter.element(1),
      stream.element(2),
    ).toStack();
    for (const part of [output.declaration, input.declaration, add])
      expect(code).toContain(compact(part));
    expect(counter.setAtomic(false).isAtomic).toBe(false);
    expect(counter.bind(0, first).declaration).toContain("array<u32>");
    expect(counter.toReadOnly().access).toBe("readOnly");
    expect(counter.bind(0, first).binding.access).toBe("read-only");
    expect(stream.setAccess("readWrite").access).toBe("readWrite");

    // Dispatch the earlier snapshot after editing both nodes.
    const shader = [
      output.declaration,
      input.declaration,
      "@compute @workgroup_size(1) fn main() {",
      add,
      "}",
    ].join("\n");
    expect(
      cache.dispatch({
        shader,
        bindings: [output.binding, input.binding],
        workgroups: [1, 1, 1],
      }),
    ).toBe(true);
    const entries = gpu.callsOf("device.createBindGroupLayout")[0].args[0]
      .entries;
    // The r187 bindings of that kernel have readWrite and readOnly access.
    expect(entries.map((entry) => entry.buffer.type)).toEqual([
      "storage",
      "read-only-storage",
    ]);
  } finally {
    first.dispose();
    second.dispose();
    cache.dispose();
  }
});

it("emits signed atomics and rejects invalid storage states before changing access", () => {
  const gpu = createRecordingGpu();
  const buffer = createComputeBuffer(gpu.device, { size: 16 });
  const values = new ShaderComputeStorageNode("values", "int").setAtomic(true);
  expect(values.bind(2, buffer).declaration).toContain("array<atomic<i32>>");
  expect(
    new ShaderAtomicFunctionNode("atomicAdd", values.element("lane"), -1).wgsl,
  ).toBe("atomicAdd(&values[lane], -1)");
  expect(() => values.setAccess("writeOnly")).toThrow(/access/);
  expect(() => values.toReadOnly()).toThrow(/requires readWrite/);
  expect(values.access).toBe("readWrite");
  expect(() => values.setAtomic(1)).toThrow(/boolean/);
  values.setAtomic(false).toReadOnly();
  expect(() => values.toAtomic()).toThrow(/integer/);
  expect(values.isAtomic).toBe(false);
  const weights = new ShaderComputeStorageNode("weights", "float");
  expect(() => weights.toAtomic()).toThrow(/integer/);
  expect(weights.bind(0, buffer).declaration).toContain("array<f32>");
  for (const name of ["_", "__local", "var", "a;"])
    expect(() => new ShaderComputeStorageNode(name, "int")).toThrow(
      /identifier/,
    );
  expect(() => new ShaderComputeStorageNode("x", "u32")).toThrow(/elements/);
  for (const index of [-1, 0.5, 0x100000000]) {
    expect(() => values.bind(index, buffer)).toThrow(/slot/);
    expect(() => values.element(index)).toThrow(/index/);
  }
  expect(() => values.bind(0, {})).toThrow(/live/);
  buffer.dispose();
  expect(() => values.bind(0, buffer)).toThrow(/live/);
});
