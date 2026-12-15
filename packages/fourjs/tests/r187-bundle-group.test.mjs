import { expect, it, vi } from "vitest";
import * as T from "three/webgpu";
import {
  BundleGroup,
  Group,
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  Mesh,
  RenderTarget,
  buildRenderList,
  createRenderStatistics,
} from "@fourjs/render";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
import {
  decodeSceneDocument,
  encodeSceneDocument,
  serializeScene,
  instantiateSceneNodes,
} from "@fourjs/serialization";
import {
  cloneSceneNode,
  registerSceneNodeTypes,
  parseThreeObject,
  writeThreeObject,
} from "../src/index.js";

it("matches r187 BundleGroup static policy, explicit revisions and serialized descendants", () => {
  const ref = new T.BundleGroup();
  ref.add(new T.Group());
  ref.renderOrder = 7;
  const group = new BundleGroup();
  expect(group.static).toBe(ref.static);
  for (const value of [true, false, true, true]) {
    group.needsUpdate = ref.needsUpdate = value;
    expect(group.version).toBe(ref.version);
  }
  expect(group.version).toBe(3);
  for (const flag of [true, false]) {
    ref.static = flag;
    const input = ref.toJSON(),
      asset = parseThreeObject(input);
    try {
      expect(asset.root).toBeInstanceOf(BundleGroup);
      expect(asset.root.static).toBe(flag);
      expect(asset.root.groupRenderOrder).toBe(7);
      expect(asset.root.children[0]).toBeInstanceOf(Group);
      const output = writeThreeObject(asset.root).object;
      expect(output).toMatchObject({
        type: input.object.type,
        static: flag,
        renderOrder: 7,
      });
      expect(output.children[0].uuid).toBe(input.object.children[0].uuid);
    } finally {
      asset.dispose();
    }
  }
  const input = ref.toJSON();
  input.object.static = "false";
  expect(() => parseThreeObject(input)).toThrow(/static/);
});

it("keeps pooled render items in the nearest bundle revision across reparenting", () => {
  const outer = new BundleGroup(),
    inner = new BundleGroup(),
    scene = new Scene();
  const material = new UnlitMaterial(),
    geometry = planeGeometry(),
    mesh = new Mesh(geometry, material);
  const out = [];
  const key = () => buildRenderList(scene, out)[0].renderBundleKey;
  scene.add(outer);
  outer.add(inner);
  inner.add(mesh);
  try {
    expect(key()).toBe(inner.renderBundleKey);
    inner.static = false;
    expect(key()).toBeNull();
    outer.add(mesh);
    expect(key()).toBe(outer.renderBundleKey);
    const prior = key();
    outer.needsUpdate = true;
    expect(key()).not.toBe(prior);
    scene.add(mesh);
    expect(key()).toBeNull();
  } finally {
    material.dispose();
    geometry.dispose();
  }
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
  const draw = (output) => {
    resolveWorldTransforms(scene);
    gpu.reset();
    submitted.length = 0;
    renderer.statistics = createRenderStatistics();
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
    target.dispose();
    material.dispose();
    geometry.dispose();
    plain.dispose();
    renderer.dispose();
  }
});

it("keeps static policy but creates fresh recording identities on copies and .four reload", () => {
  const io = registerSceneNodeTypes();
  const source = new BundleGroup();
  source.add(new Group());
  source.groupRenderOrder = 4;
  source.needsUpdate = true;
  for (const active of [false, true]) {
    source.static = active;
    const document = decodeSceneDocument(
      encodeSceneDocument(serializeScene(source, io.components, io.write)),
    );
    const restored = instantiateSceneNodes(document, io.components, io.read)[0];
    expect(restored.id).toBe(source.id);
    for (const copy of [cloneSceneNode(source), restored]) {
      expect(copy).toBeInstanceOf(BundleGroup);
      expect(copy.static).toBe(active);
      expect(copy.groupRenderOrder).toBe(4);
      expect(copy.version).toBe(0);
      expect(copy.children).toHaveLength(1);
      if (active) expect(copy.renderBundleKey).not.toBe(source.renderBundleKey);
    }
  }
  expect(() =>
    io.read.nodeFactory({
      type: io.write.nodeTypeOf(source),
      data: { static: 42 },
    }),
  ).toThrow(/static/);
});
