import { planeGeometry } from "@fourjs/geometry";
import { Mesh, RenderTarget } from "@fourjs/render";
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
import * as T from "three/webgpu";

/** Compares native and original float16 targets, reusing each shader for all its live uniform samples. */
export async function withNoiseTargets(gpu, visit, alsoWebgl = false) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer(),
    ref = new T.WebGPURenderer({
      forceWebGL: !gpu,
      canvas: document.createElement("canvas"),
    });
  const renderers = alsoWebgl ? [native, new WebglRenderer()] : [native];
  const targets = renderers.map(
    () => new RenderTarget({ width: 1, height: 1, format: "rgba16float" }),
  );
  const rt = new T.RenderTarget(1, 1, { type: T.HalfFloatType });
  const geometry = planeGeometry({ width: 2, height: 2 }),
    refGeometry = new T.PlaneGeometry(2, 2);
  const scene = new Scene(),
    referenceScene = new T.Scene(),
    camera = new OrthographicCamera({ near: 0.1, far: 10 }),
    tc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = tc.position.z = 2;
  const view = createFullscreenViewport(camera);
  try {
    for (const renderer of renderers)
      await renderer.initialize({ canvas: document.createElement("canvas") });
    await ref.init();
    ref.setSize(1, 1);
    ref.setRenderTarget(rt);

    return await visit(async (material, rm, body) => {
      const mesh = new Mesh(geometry, material),
        rmesh = new T.Mesh(refGeometry, rm);
      scene.add(mesh);
      referenceScene.add(rmesh);
      resolveWorldTransforms(scene);
      try {
        return await body(async () => {
          const actuals = [];
          for (const [i, renderer] of renderers.entries()) {
            renderer.render(scene, [view], undefined, targets[i]);
            actuals.push(
              Array.from(
                new Float32Array(await renderer.readPixels(targets[i])),
              ).slice(0, 4),
            );
          }
          ref.render(referenceScene, tc);
          const read = await ref.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1);
          return {
            actual: actuals[0],
            additionalWebgl: actuals[1],
            reference: Array.from(read.slice(0, 4), T.DataUtils.fromHalfFloat),
          };
        });
      } finally {
        scene.remove(mesh);
        referenceScene.remove(rmesh);
        material.dispose();
        rm.dispose();
      }
    });
  } finally {
    geometry.dispose();
    refGeometry.dispose();
    for (const target of targets) target.dispose();
    rt.dispose();
    for (const renderer of renderers) renderer.dispose();
    ref.dispose();
  }
}
