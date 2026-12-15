import { expect, it, vi } from "vitest";
import {
  BundleGroup,
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { Mesh, RenderTarget, createRenderStatistics } from "@fourjs/render";
import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
import { WebgpuRenderer } from "../src/webgpu-renderer.js";
import { StaticDrawBundles } from "../src/wgpu-static-bundle.js";

it("invalidates draw commands when geometry, count, pipeline, binding or offset changes", () => {
  const cache = new StaticDrawBundles(),
    key = {},
    pose = {};
  const encoder = {
    setPipeline: vi.fn(),
    setBindGroup: vi.fn(),
    setVertexBuffer: vi.fn(),
    setIndexBuffer: vi.fn(),
    draw: vi.fn(),
    drawIndexed: vi.fn(),
    finish: () => ({}),
  };
  const device = { createRenderBundleEncoder: vi.fn(() => encoder) };
  const pass = { executeBundles: vi.fn() };
  const geometry = { positionBuffer: {}, count: 3 };
  let record = geometry,
    pipeline = {},
    binding = {},
    offset = 0;
  const submit = () =>
    cache.execute(
      device,
      pass,
      key,
      pose,
      record,
      pipeline,
      binding,
      offset,
      "rgba8unorm",
      null,
    );
  for (const change of [
    () => {},
    () => {
      geometry.count = 6;
    },
    () => {
      record = { ...geometry, indexBuffer: {}, indexFormat: "uint16" };
    },
    () => {
      pipeline = {};
    },
    () => {
      binding = {};
    },
    () => {
      offset = 256;
    },
  ]) {
    change();
    expect(submit()).toBe(true);
    expect(submit()).toBe(true);
  }
  expect(encoder.draw.mock.calls).toEqual([[3], [6]]);
  expect(encoder.drawIndexed).toHaveBeenCalledTimes(4);
  expect(encoder.setBindGroup).toHaveBeenLastCalledWith(0, binding, [256]);
  expect(pass.executeBundles).toHaveBeenCalledTimes(12);
  const last = pass.executeBundles.mock.calls.at(-1)[0];
  expect(pass.executeBundles.mock.calls.at(-2)[0]).toBe(last);
  expect(pass.executeBundles.mock.calls.at(-3)[0]).not.toBe(last);
});

it("records eligible static commands once, updates uniforms, and falls back without bundle support", async () => {
  const gpu = createRecordingGpu(),
    renderer = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, () => renderer.initialize({ canvas: gpu.canvas }));
  renderer.resize(32, 32);
  const scene = new Scene(),
    group = new BundleGroup(),
    camera = new OrthographicCamera({ left: -4, right: 4, top: 4, bottom: -4 });
  camera.position.set(0, 0, 3);
  const views = [createFullscreenViewport(camera)];
  const material = new UnlitMaterial(),
    geometry = planeGeometry(),
    plain = new BufferGeometry({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    });
  const a = new Mesh(geometry, material),
    b = new Mesh(plain, material);
  scene.add(group, camera);
  group.add(a, b);
  const target = new RenderTarget({ width: 4, height: 4, depth: false });
  const stencil = new RenderTarget({ width: 4, height: 4, stencil: true });
  const msaa = new RenderTarget({ width: 4, height: 4, samples: 4 });
  const pass = gpu.device
    .createCommandEncoder()
    .beginRenderPass({ colorAttachments: [] });
  const submitted = [];
  pass.executeBundles = ([bundle]) => submitted.push(bundle);
  const encode = vi.fn((descriptor) => {
    const commands = [];
    const call =
      (name) =>
      (...args) =>
        commands.push([name, ...args]);
    return {
      setPipeline: call("pipeline"),
      setBindGroup: call("binding"),
      setVertexBuffer: call("vertex"),
      setIndexBuffer: call("index"),
      drawIndexed: call("drawIndexed"),
      draw: call("draw"),
      finish: () => ({ commands, descriptor }),
    };
  });
  const draw = (output, stats = true) => {
    resolveWorldTransforms(scene);
    gpu.reset();
    submitted.length = 0;
    renderer.statistics = stats ? createRenderStatistics() : null;
    renderer.render(scene, views, undefined, output);
    return [...submitted];
  };
  try {
    expect(draw()).toEqual([]);
    expect(gpu.callsOf("pass.drawIndexed")).toHaveLength(1);
    gpu.device.createRenderBundleEncoder = encode;
    const first = draw();
    expect(first).toHaveLength(2);
    expect(first.map((e) => e.commands.at(-1))).toEqual([
      ["drawIndexed", 6],
      ["draw", 3],
    ]);
    expect(first[0].descriptor.depthStencilFormat).toBe("depth24plus");
    expect(first[0].commands[1][3]).not.toEqual(first[1].commands[1][3]);
    const before = gpu.callsOf("queue.writeBuffer").at(-1).args[2].slice();
    a.position.set(1, 0, 0);
    const next = draw();
    expect(next[0]).toBe(first[0]);
    expect(next[1]).toBe(first[1]);
    expect(encode).toHaveBeenCalledTimes(2);
    expect(renderer.statistics.drawCalls).toBeGreaterThanOrEqual(2);
    expect(gpu.callsOf("queue.writeBuffer").at(-1).args[2]).not.toEqual(before);
    expect(draw(undefined, false)).toEqual(first);
    expect(draw(stencil)).toEqual([]);
    expect(draw(msaa)).toEqual([]);
    geometry.setDrawRange(0, 3);
    expect(draw()).toEqual([first[1]]);
    expect(gpu.callsOf("pass.drawIndexed")[0].args[0]).toBe(3);
    a.visible = false;
    const one = draw();
    expect(one).toHaveLength(1);
    expect(one[0]).not.toBe(first[1]);
    group.needsUpdate = true;
    expect(draw()[0]).not.toBe(one[0]);
    const offscreen = draw(target);
    expect(offscreen[0].descriptor.depthStencilFormat).toBeUndefined();
    expect(draw(target)[0]).toBe(offscreen[0]);
    group.static = false;
    expect(draw()).toEqual([]);
    expect(gpu.callsOf("pass.draw").some((c) => c.args[0] === 3)).toBe(true);
    group.static = true;
    expect(draw()[0]).not.toBe(one[0]);
    delete pass.executeBundles;
    expect(draw()).toEqual([]);
  } finally {
    msaa.dispose();
    stencil.dispose();
    target.dispose();
    material.dispose();
    geometry.dispose();
    plain.dispose();
    renderer.dispose();
  }
});
