import { expect, it } from "vitest";
import * as T from "three/webgpu";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Frustum, Matrix4 } from "@fourjs/math";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  RenderGraph,
  NullRenderer,
  Renderable,
  buildRenderList,
  buildViewRenderList,
  pmremLodToRoughness,
} from "../src/index.js";

it("matches StandardDrawingPipeline orthographic culling across both horizontal bounds", () => {
  const ref = new T.StandardDrawingPipeline(),
    camera = new T.OrthographicCamera(-4, 4, 4, -4, 0.1, 100);
  camera.position.z = 10;
  camera.updateMatrixWorld();
  ref.renderer = { sortObjects: true };
  ref.begin(camera, {});
  const mesh = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial());
  const native = new OrthographicCamera({
    left: -4,
    right: 4,
    top: 4,
    bottom: -4,
    near: 0.1,
    far: 100,
  });
  native.transform.position.set(0, 0, 10);
  native.updateProjectionMatrix();
  native.updateViewMatrix();
  const view = createFullscreenViewport(native);
  const frustum = new Frustum().setFromViewProjection(
    new Matrix4().copy(native.projectionMatrix).multiply(native.viewMatrix),
  );
  const geometry = planeGeometry({ width: 1, height: 1 }),
    material = new UnlitMaterial();
  const scene = new Scene(),
    item = new Renderable(geometry, material);
  scene.add(item);
  const original = new T.Scene();
  original.add(mesh);
  expect(ref.prepareAsync(original, camera)).toBeUndefined();
  const entries = [];
  const list = {
    begin() {
      entries.length = 0;
    },
    push(object, geometry, material, groupOrder) {
      entries.push({ object, geometry, material, groupOrder });
    },
    finish() {
      return entries.length;
    },
  };
  try {
    for (const x of [-7, -4, 0, 4, 7]) {
      item.transform.position.set(x, 0, 0);
      mesh.position.x = x;
      mesh.updateMatrixWorld();
      resolveWorldTransforms(scene);
      const culled =
        buildViewRenderList(buildRenderList(scene, []), view, [], { frustum })
          .length === 0;
      expect(culled, String(x)).toBe(ref.isCulled(mesh, camera));
      expect(culled).toBe(Math.abs(x) === 7);
      ref.beginRenderList(list);
      ref.project(original, camera, 8, list, null);
      ref.finishRenderList(list);
      const projected = entries.slice();
      ref.beginRenderList(list);
      if (!culled)
        ref.pushRenderItem(
          list,
          mesh,
          mesh.geometry,
          mesh.material,
          8,
          0,
          null,
          null,
        );
      ref.finishRenderList(list);
      expect(projected).toEqual(entries);
      expect(projected).toHaveLength(culled ? 0 : 1);
    }
  } finally {
    ref.dispose();
    mesh.material.dispose();
    mesh.geometry.dispose();
    geometry.dispose();
    material.dispose();
  }
});

it.each([
  ["DirectRenderPipeline", (renderer) => new T.DirectRenderPipeline(renderer)],
  ["RenderPipeline", (renderer) => new T.RenderPipeline(renderer)],
  ["PostProcessing", (renderer) => new T.PostProcessing(renderer)],
])("matches successful pipeline callback order for %s", (_name, create) => {
  const actual = [],
    expected = [];
  const graph = new RenderGraph(),
    native = new NullRenderer();
  graph.events.on("beforeRenderPipeline", () => actual.push("before"));
  graph.events.on("afterRenderPipeline", () => actual.push("after"));
  graph.addPass("draw", {
    kind: "custom",
    execute: () => actual.push("draw"),
  });
  const renderer = new T.WebGPURenderer({ canvas: { width: 1, height: 1 } });
  renderer.render = () => expected.push("draw");
  const pipeline = create(renderer);
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera();
  try {
    // First draw creates the context where r187 registers compiled TSL callbacks.
    pipeline.render(scene, camera);
    expected.length = 0;
    pipeline._contextData.onBeforePipelineCallbacks.push(() =>
      expected.push("before"),
    );
    pipeline._contextData.onAfterPipelineCallbacks.push(() =>
      expected.push("after"),
    );
    for (let frame = 0; frame < 2; frame++) {
      pipeline.render(scene, camera);
      graph.execute(native);
    }
    expect(actual).toEqual(expected);
    expect(actual).toEqual([
      "before",
      "draw",
      "after",
      "before",
      "draw",
      "after",
    ]);
  } finally {
    pipeline.dispose();
    graph.dispose();
    native.dispose();
  }
});

it("matches r187 fractional roughness at every level of the captured cube", () => {
  for (const count of [0, 1, 4, 7, 9])
    for (let lod = 0; lod <= count; lod += 0.5)
      expect(pmremLodToRoughness(lod, count)).toBe(
        T.PMREMGenerator.lodToRoughness(lod, count),
      );
});

it("runs a direct scene followed by two initialized fullscreen passes in graph order", async () => {
  const actual = [],
    expected = [];
  const native = new NullRenderer(),
    graph = new RenderGraph();
  const renderer = new T.WebGPURenderer({ canvas: { width: 1, height: 1 } });
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera();
  const direct = new T.DirectRenderPipeline(renderer),
    pipeline = new T.RenderPipeline(renderer),
    quad = new T.QuadMesh(new T.MeshBasicNodeMaterial());
  let ready = false;
  renderer.init = async () => {
    ready = true;
  };
  renderer.render = (object, view) => {
    if (object === scene && view === camera) expected.push("scene");
    else if (ready && object.isMesh && view.isOrthographicCamera)
      expected.push("screen");
  };
  for (const [name, kind] of [
    ["geometry", "scene"],
    ["post", "screen"],
    ["output", "screen"],
  ]) {
    graph.addPass(name, { kind: "custom", execute: () => actual.push(kind) });
  }
  try {
    direct.render(scene, camera);
    await pipeline.renderAsync();
    await quad.renderAsync(renderer);
    expect(graph.execute(native)).toBe(3);
    expect(expected).toEqual(["scene", "screen", "screen"]);
    expect(actual).toEqual(expected);
  } finally {
    quad.material.dispose();
    pipeline.dispose();
    direct.dispose();
    graph.dispose();
    native.dispose();
  }
});
