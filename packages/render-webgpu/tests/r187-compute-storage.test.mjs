import * as T from "three/webgpu";
import * as S from "three/tsl";
import { expect, it } from "vitest";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import {
  ShaderAtomicFunctionNode,
  ShaderComputeStorageNode,
} from "../src/shader-compute-class.js";
import { createComputeBuffer, WgpuComputeCache } from "../src/wgpu-compute.js";

// Compare the WGSL and binding layouts offline. A recording device has no shader execution.
function build(kernel) {
  const renderer = new T.WebGPURenderer({
    canvas: { width: 1, height: 1, style: {} },
  });
  renderer.hasFeature = () => false;
  renderer._bindings = { getSharedBindGroup: (g) => g };
  const builder = new T.WGSLNodeBuilder(kernel, renderer);
  builder.compute = kernel;
  builder.build();
  return builder;
}

const compact = (text) => text.replace(/\s+/g, "");
// r187 wraps each storage array in a single-field struct.
function unwrapped(shader) {
  const records = new Map();
  const code = compact(shader).replace(
    /struct(\w+Struct)\{value:(array<[^}]+>)\};/g,
    (_, name, type) => {
      records.set(name, type);
      return "";
    },
  );
  return code
    .replace(/:(\w+Struct);/g, (_, name) => ":" + records.get(name) + ";")
    .replaceAll(".value[", "[");
}

it("keeps storage access, scalar atomics and native dispatch layouts in sync with the r187 kernel", () => {
  const words = new T.StorageBufferNode(
    new T.StorageBufferAttribute(new Uint32Array(8), 1),
    "uint",
    8,
  );
  words.setName("counts");
  const inputs = new T.StorageBufferNode(
    new T.StorageBufferAttribute(new Uint32Array(8), 1),
    "uint",
    8,
  );
  inputs.setName("inputs");
  const counter = new ShaderComputeStorageNode("counts", "uint");
  const stream = new ShaderComputeStorageNode("inputs", "uint");
  expect(counter.access).toBe(words.access);
  expect(stream.toReadOnly().access).toBe(inputs.setAccess("readOnly").access);
  expect(counter.toAtomic().isAtomic).toBe(words.toAtomic().isAtomic);

  const kernel = S.Fn(() => {
    S.atomicAdd(words.element(S.uint(1)), inputs.element(S.uint(2)));
  })().computeKernel([1, 1, 1]);
  const reference = build(kernel);
  const code = unwrapped(reference.computeShader);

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
    expect(counter.setAtomic(false).isAtomic).toBe(
      words.setAtomic(false).isAtomic,
    );
    expect(counter.bind(0, first).declaration).toContain("array<u32>");
    expect(counter.toReadOnly().access).toBe(words.toReadOnly().access);
    expect(counter.bind(0, first).binding.access).toBe("read-only");
    expect(stream.setAccess("readWrite").access).toBe(
      inputs.setAccess("readWrite").access,
    );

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
    const [{ bindings }] = reference.getBindings();
    expect(entries.map((entry) => entry.buffer.type)).toEqual(
      bindings.map(({ access }) =>
        access === "readOnly" ? "read-only-storage" : "storage",
      ),
    );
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
