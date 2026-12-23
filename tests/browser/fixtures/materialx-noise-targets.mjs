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

/** Compares native float16 targets to the r187 pixels in the caller's recorded group, reusing each shader for all its uniform samples. */
export async function withNoiseTargets(gpu, r187, visit, alsoWebgl = false) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const renderers = alsoWebgl ? [native, new WebglRenderer()] : [native];
  const targets = renderers.map(
    () => new RenderTarget({ width: 1, height: 1, format: "rgba16float" }),
  );
  const geometry = planeGeometry({ width: 2, height: 2 });
  const scene = new Scene(),
    camera = new OrthographicCamera({ near: 0.1, far: 10 });
  camera.position.z = 2;
  const view = createFullscreenViewport(camera);
  try {
    for (const renderer of renderers)
      await renderer.initialize({ canvas: document.createElement("canvas") });

    return await visit(async (material, body) => {
      const mesh = new Mesh(geometry, material);
      scene.add(mesh);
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
          return {
            actual: actuals[0],
            additionalWebgl: actuals[1],
            reference: r187("pixel"),
          };
        });
      } finally {
        scene.remove(mesh);
        material.dispose();
      }
    });
  } finally {
    geometry.dispose();
    for (const target of targets) target.dispose();
    for (const renderer of renderers) renderer.dispose();
  }
}
