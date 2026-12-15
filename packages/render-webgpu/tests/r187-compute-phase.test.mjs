import * as T from "three/webgpu";
import { uint } from "three/tsl";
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

// Keep r187's NodeFrame scheduler, Renderer.compute lifecycle, and WebGPU
// backend command encoding. Stand in for animation and pipeline compilation
// so both implementations can submit to the same kind of recording device.
function referenceRenderer(gpu) {
  const renderer = new T.WebGPURenderer({
    canvas: { width: 32, height: 32, style: {} },
  });
  renderer._initialized = true;
  renderer.backend.renderer = renderer;
  renderer.backend.device = {
    ...gpu.device,
    limits: { maxComputeWorkgroupsPerDimension: 4 },
  };
  renderer._animation = { start() {} };
  renderer._nodes = {
    nodeFrame: new T.NodeFrame(),
    updateBeforeForCompute() {},
    updateForCompute() {},
    updateAfterForCompute() {},
    delete() {},
  };
  renderer._bindings = {
    updateForCompute() {},
    getForCompute: () => [],
    deleteForCompute() {},
  };
  const pipelines = new WeakMap();
  renderer._pipelines = {
    has: (node) => pipelines.has(node),
    getForCompute(node) {
      if (!pipelines.has(node)) pipelines.set(node, {});
      return pipelines.get(node);
    },
    delete: (node) => pipelines.delete(node),
  };
  return renderer;
}

const dispatches = (gpu) =>
  gpu.callsOf("computePass.dispatchWorkgroups").map(({ args }) => args);

it("matches r187 init timing, self-suppression and dispatches across frame boundaries", async () => {
  const refGpu = createRecordingGpu();
  const reference = referenceRenderer(refGpu);
  const gpu = createRecordingGpu();
  const renderer = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, () => renderer.initialize({ canvas: gpu.canvas }));
  gpu.reset();

  const ref = new T.ComputeNode(uint(0), [4, 2]);
  const node = new ShaderComputeNode("let item = instanceIndex;", [4, 2]);
  expect(ref.setName("first pass")).toBe(ref);
  expect(node.setName("first pass")).toBe(node);
  expect(node.name).toBe(ref.name);
  const refInit = [];
  const init = [];
  function observe(owner, api, tape, calls) {
    return function (event) {
      calls.push([
        this === owner,
        event.renderer === api,
        this.name,
        dispatches(tape).length,
      ]);
      this.count = 42;
    };
  }
  expect(ref.onInit(observe(ref, reference, refGpu, refInit))).toBe(ref);
  expect(node.onInit(observe(node, renderer, gpu, init))).toBe(node);
  const frame = reference._nodes.nodeFrame;
  frame.renderer = reference;
  const input = { renderer, maxWorkgroupsPerDimension: 4 };
  expect(node.getUpdateBeforeType({ compute: node })).toBe(
    ref.getUpdateBeforeType({ compute: ref }),
  );
  expect(node.getUpdateBeforeType({ compute: null })).toBe(
    ref.getUpdateBeforeType(frame),
  );
  function schedule(id, self = false) {
    frame.frameId = id;
    frame.compute = self ? ref : null;
    frame.updateBeforeNode(ref);
    node.updateBefore({ ...input, frameId: id, compute: self ? node : null });
    expect(init).toEqual(refInit);
    expect(dispatches(gpu)).toEqual(dispatches(refGpu));
  }

  schedule(0);
  schedule(1, true);
  expect(init).toEqual([]);
  schedule(1);
  schedule(1);
  expect(dispatches(gpu)).toEqual([[4, 2, 1]]);
  expect(gpu.callsOf("device.createShaderModule")[0].args[0].code).toContain(
    "instanceIndex >= 42u",
  );
  ref.count = node.count = 9;
  schedule(2);
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(ref.label("next pass")).toBe(ref);
    expect(node.label("next pass")).toBe(node);
  } finally {
    warning.mockRestore();
  }
  ref.count = node.count = null;
  ref.dispatchSize = node.dispatchSize = [2, 3, 2];
  schedule(3);
  expect(gpu.callsOf("encoder.beginComputePass").at(-1).args[0].label).toBe(
    "fourJS:compute:" + ref.name,
  );
  expect(
    gpu.callsOf("device.createShaderModule").at(-1).args[0].code,
  ).not.toContain("instanceIndex >=");
  ref.dispose();
  node.dispose();
  schedule(3);
  ref.dispatchSize = node.dispatchSize = null;
  ref.updateBefore({ renderer: reference });
  node.updateBefore(input);
  expect(init).toEqual(refInit);
  expect(init).toEqual([
    [true, true, "first pass", 0],
    [true, true, "next pass", 3],
  ]);
  expect(dispatches(gpu)).toEqual(dispatches(refGpu));
  expect(dispatches(gpu)).toEqual([
    [4, 2, 1],
    [2, 1, 1],
    [2, 3, 2],
    [4, 2, 1],
  ]);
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
  const ref = new T.WorkgroupInfoNode("Workgroup", "uint", 8);
  const node = new ShaderWorkgroupInfoNode("Workgroup", "uint", 8);
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(ref.label("lanes")).toBe(ref);
    expect(node.label("lanes")).toBe(node);
  } finally {
    warning.mockRestore();
  }
  const renderer = referenceRenderer(createRecordingGpu());
  const compact = (source) => source.replace(/\s+/g, "");
  for (const scope of ["Private", "Workgroup"]) {
    expect(ref.setScope(scope)).toBe(ref);
    expect(node.setScope(scope)).toBe(node);
    const builder = new T.WGSLNodeBuilder(null, renderer);
    builder.setShaderStage("compute");
    expect(ref.generate(builder)).toBe(node.name);
    expect(compact(node.declaration())).toBe(
      compact(builder.getScopedArrays("compute")),
    );
    expect(node.getInputType()).toBe(ref.getInputType());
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
