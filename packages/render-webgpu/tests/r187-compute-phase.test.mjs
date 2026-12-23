import { expect, it, vi } from "vitest";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
import {
  ShaderComputeNode,
  ShaderWorkgroupInfoNode,
  WebgpuRenderer,
} from "../src/index.js";

const dispatches = (gpu) =>
  gpu.callsOf("computePass.dispatchWorkgroups").map(({ args }) => args);

it("matches r187 init timing, self-suppression and dispatches across frame boundaries", async () => {
  // What r187's NodeFrame, ComputeNode and WebGPU backend report for this
  // sequence: [this is the node, event has its renderer, name, dispatches so
  // far] for each init call, and the size of each dispatch.
  const inits = [
    [true, true, "first pass", 0],
    [true, true, "next pass", 3],
  ];
  const sizes = [
    [4, 2, 1],
    [2, 1, 1],
    [2, 3, 2],
    [4, 2, 1],
  ];
  const gpu = createRecordingGpu();
  const renderer = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, () => renderer.initialize({ canvas: gpu.canvas }));
  gpu.reset();

  const node = new ShaderComputeNode("let item = instanceIndex;", [4, 2]);
  expect(node.setName("first pass")).toBe(node);
  expect(node.name).toBe("first pass");
  const init = [];
  expect(
    node.onInit(function (event) {
      init.push([
        this === node,
        event.renderer === renderer,
        this.name,
        dispatches(gpu).length,
      ]);
      this.count = 42;
    }),
  ).toBe(node);
  const input = { renderer, maxWorkgroupsPerDimension: 4 };
  expect(node.getUpdateBeforeType({ compute: node })).toBe("none");
  expect(node.getUpdateBeforeType({ compute: null })).toBe("frame");
  function schedule(id, initCount, dispatchCount, self = false) {
    node.updateBefore({ ...input, frameId: id, compute: self ? node : null });
    expect(init).toEqual(inits.slice(0, initCount));
    expect(dispatches(gpu)).toEqual(sizes.slice(0, dispatchCount));
  }

  schedule(0, 0, 0);
  schedule(1, 0, 0, true);
  expect(init).toEqual([]);
  schedule(1, 1, 1);
  schedule(1, 1, 1);
  expect(dispatches(gpu)).toEqual([[4, 2, 1]]);
  expect(gpu.callsOf("device.createShaderModule")[0].args[0].code).toContain(
    "instanceIndex >= 42u",
  );
  node.count = 9;
  schedule(2, 1, 2);
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(node.label("next pass")).toBe(node);
  } finally {
    warning.mockRestore();
  }
  node.count = null;
  node.dispatchSize = [2, 3, 2];
  schedule(3, 1, 3);
  expect(gpu.callsOf("encoder.beginComputePass").at(-1).args[0].label).toBe(
    "fourJS:compute:next pass",
  );
  expect(
    gpu.callsOf("device.createShaderModule").at(-1).args[0].code,
  ).not.toContain("instanceIndex >=");
  node.dispose();
  schedule(3, 1, 3);
  node.dispatchSize = null;
  node.updateBefore(input);
  expect(init).toEqual(inits);
  expect(dispatches(gpu)).toEqual(sizes);
  renderer.dispose();
});

it("retries failed initialization and submits a bound kernel once per renderer and frame", async () => {
  const gpu = createRecordingGpu();
  const renderer = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, () => renderer.initialize({ canvas: gpu.canvas }));
  const storage = renderer.createComputeBuffer({ size: 64 });
  const node = new ShaderComputeNode("outputData[instanceIndex] = 2u;", [8]);
  const frame = {
    renderer,
    frameId: 1,
    declarations:
      "@group(0) @binding(0) var<storage, read_write> outputData: array<u32>;",
    bindings: [storage],
  };
  const started = [];
  node.onInit((event) => {
    started.push(event.renderer);
    if (started.length === 1) throw new Error("retry");
    node.updateBefore(frame);
    node.count = 16;
  });
  expect(() => node.updateBefore(frame)).toThrow("retry");
  node.updateBefore(frame);
  node.updateBefore(frame);
  expect(dispatches(gpu)).toEqual([[2, 1, 1]]);
  expect(gpu.countOf("computePass.setBindGroup")).toBe(1);
  const source = gpu.callsOf("device.createShaderModule").at(-1).args[0].code;
  expect(source).toContain(frame.declarations);
  expect(source).toContain("fn computeMain(");
  expect(source).toContain(node.computeNode);
  const second = { compute: vi.fn() };
  node.updateBefore({ ...frame, renderer: second });
  expect(started).toEqual([renderer, renderer, second]);
  expect(second.compute).toHaveBeenCalledOnce();
  storage.dispose();
  renderer.dispose();
});

it("switches the declaration's address space and name like the r187 WGSL builder", () => {
  const node = new ShaderWorkgroupInfoNode("Workgroup", "uint", 8);
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(node.label("lanes")).toBe(node);
  } finally {
    warning.mockRestore();
  }
  const compact = (source) => source.replace(/\s+/g, "");
  // WGSLNodeBuilder.getScopedArrays and getInputType in r187 for each scope
  for (const [scope, declaration, inputType] of [
    ["Private", "var<private> lanes: array< u32, 8 >;", "PrivateArray"],
    ["Workgroup", "var<workgroup> lanes: array< u32, 8 >;", "WorkgroupArray"],
  ]) {
    expect(node.setScope(scope)).toBe(node);
    expect(node.name).toBe("lanes");
    expect(compact(node.declaration())).toBe(compact(declaration));
    expect(node.getInputType()).toBe(inputType);
  }
  expect(() => node.label("illegal name")).toThrow(/identifier/);
  expect(() => node.setScope("storage")).toThrow(/scope/);
  node.toAtomic();
  expect(() => node.setScope("Private")).toThrow(/atomics/);
  expect(node.scope).toBe("Workgroup");
  node.setAtomic(false).setScope("Private");
  expect(() => node.toAtomic()).toThrow(/atomics/);
  expect(node.isAtomic).toBe(false);
});
