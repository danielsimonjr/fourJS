import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderGraph, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/pipeline-event-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.pipelineEvents = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: 2, height: 2 });
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(
    b.uniform("r", "float"),
    b.uniform("g", "float"),
    0,
    1,
  );
  const material = b.build(),
    geo = planeGeometry({ width: 2, height: 2 });
  const graph = new RenderGraph(),
    scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  scene.add(new Mesh(geo, material), camera);
  resolveWorldTransforms(scene);
  graph.addPass("scene", {
    root: scene,
    views: [createFullscreenViewport(camera)],
    target,
  });
  const trace = [];
  const referenceTrace = [];
  let red = 0,
    green = 0;
  graph.events.on("beforeRenderPipeline", () => {
    trace.push("before red");
    material.setUniform("r", red);
  });
  graph.events.on("beforeRenderPipeline", () => {
    trace.push("before green");
    material.setUniform("g", green);
  });
  graph.events.on("afterRenderPipeline", () => {
    trace.push("after red");
    material.setUniform("r", 0);
  });
  graph.events.on("afterRenderPipeline", () => {
    trace.push("after green");
    material.setUniform("g", 0);
  });
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    native.resize(2, 2);
    graph.execute(native);
    const rows = [];
    for (const values of [
      [0.25, 0.5],
      [0.75, 0.25],
      [0.5, 1],
    ]) {
      [red, green] = values;
      trace.length = 0;
      referenceTrace.length = 0;
      graph.execute(native);
      rows.push({
        actual: Array.from(
          new Uint8Array(await native.readPixels(target)).subarray(0, 4),
        ),
        reference: r187("pixel"),
        trace: [...trace],
        referenceTrace: r187("trace"),
      });
    }
    return rows;
  } finally {
    graph.dispose();
    native.dispose();
    material.dispose();
    geo.dispose();
    target.dispose();
  }
};
document.body.dataset.pipelineEvents = "ready";
