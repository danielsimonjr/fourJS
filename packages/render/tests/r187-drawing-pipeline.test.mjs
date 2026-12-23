import { expect, it } from "vitest";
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
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches r187 StandardDrawingPipeline orthographic culling across both horizontal bounds", () => {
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
      resolveWorldTransforms(scene);
      const culled =
        buildViewRenderList(buildRenderList(scene, []), view, [], { frustum })
          .length === 0;
      // r187 also culls only the plane centered at -7 and 7.
      expect(culled, String(x)).toBe(Math.abs(x) === 7);
    }
  } finally {
    geometry.dispose();
    material.dispose();
  }
});

// r187 DirectRenderPipeline, RenderPipeline and PostProcessing all run their
// registered callbacks around the draw in this order, in every frame.
it("matches successful r187 pipeline callback order", () => {
  const actual = [];
  const graph = new RenderGraph(),
    native = new NullRenderer();
  graph.events.on("beforeRenderPipeline", () => actual.push("before"));
  graph.events.on("afterRenderPipeline", () => actual.push("after"));
  graph.addPass("draw", {
    kind: "custom",
    execute: () => actual.push("draw"),
  });
  try {
    for (let frame = 0; frame < 2; frame++) graph.execute(native);
    expect(actual).toEqual([
      "before",
      "draw",
      "after",
      "before",
      "draw",
      "after",
    ]);
  } finally {
    graph.dispose();
    native.dispose();
  }
});

it("matches r187 fractional roughness at every level of a captured cube", () => {
  for (const count of [0, 1, 4, 7, 9]) {
    const expected = reference(`roughness of ${count} levels`);
    for (let i = 0; i <= 2 * count; i++)
      expect(pmremLodToRoughness(i / 2, count)).toBe(expected[i]);
  }
});

it("runs a direct scene followed by two fullscreen passes in graph order", () => {
  const actual = [];
  const native = new NullRenderer(),
    graph = new RenderGraph();
  for (const [name, kind] of [
    ["geometry", "scene"],
    ["post", "screen"],
    ["output", "screen"],
  ]) {
    graph.addPass(name, { kind: "custom", execute: () => actual.push(kind) });
  }
  try {
    expect(graph.execute(native)).toBe(3);
    // Draw order of an r187 DirectRenderPipeline, then an initialized
    // RenderPipeline and QuadMesh.
    expect(actual).toEqual(["scene", "screen", "screen"]);
  } finally {
    graph.dispose();
    native.dispose();
  }
});
