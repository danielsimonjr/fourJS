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
import * as Three from "three/webgpu";
import {
  Fn,
  OnBeforeRenderPipeline,
  OnAfterRenderPipeline,
  uniform,
  vec4,
} from "three/tsl";

window.pipelineEvents = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new Three.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const target = new RenderTarget({ width: 2, height: 2 }),
    rt = new Three.RenderTarget(2, 2);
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
  const r = uniform(0),
    g = uniform(0);
  const trace = [],
    referenceTrace = [];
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
  const output = Fn(() => {
    OnBeforeRenderPipeline(() => {
      referenceTrace.push("before red");
      r.value = red;
    });
    OnBeforeRenderPipeline(() => {
      referenceTrace.push("before green");
      g.value = green;
    });
    OnAfterRenderPipeline(() => {
      referenceTrace.push("after red");
      r.value = 0;
    });
    OnAfterRenderPipeline(() => {
      referenceTrace.push("after green");
      g.value = 0;
    });
    return vec4(r, g, 0, 1);
  })();
  const pipeline = new Three.RenderPipeline(ref, output);
  pipeline.outputColorTransform = false;
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    native.resize(2, 2);
    await ref.init();
    ref.setRenderTarget(rt);
    // r187 discovers TSL callbacks while compiling the output node on the first draw.
    pipeline.render();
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
      pipeline.render();
      graph.execute(native);
      rows.push({
        actual: Array.from(
          new Uint8Array(await native.readPixels(target)).subarray(0, 4),
        ),
        reference: Array.from(
          await ref.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1),
        ).slice(0, 4),
        trace: [...trace],
        referenceTrace: [...referenceTrace],
      });
    }
    return rows;
  } finally {
    graph.dispose();
    native.dispose();
    material.dispose();
    geo.dispose();
    target.dispose();
    pipeline.dispose();
    rt.dispose();
    await ref.dispose();
  }
};
document.body.dataset.pipelineEvents = "ready";
