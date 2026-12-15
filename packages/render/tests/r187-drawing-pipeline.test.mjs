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
} from "../src/index.js";

it("matches StandardDrawingPipeline orthographic culling across both horizontal bounds", () => {
  const ref = new T.StandardDrawingPipeline(),
    camera = new T.OrthographicCamera(-4, 4, 4, -4, 0.1, 100);
  camera.position.z = 10;
  camera.updateMatrixWorld();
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
    }
  } finally {
    ref.dispose();
    mesh.material.dispose();
    mesh.geometry.dispose();
    geometry.dispose();
    material.dispose();
  }
});

it.each([T.DirectRenderPipeline, T.RenderPipeline, T.PostProcessing])(
  "matches successful pipeline callback order for %s",
  (Pipeline) => {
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
    const pipeline = new Pipeline(renderer);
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
  },
);
