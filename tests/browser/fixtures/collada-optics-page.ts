import { createColladaSceneLoader } from "@fourjs/assets";
import { RenderTarget } from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { instantiateCollada } from "fourJS";

/** Measures the effect of each imported camera and light with a native readback. */
export async function probeColladaOptics(
  backend: "webgl" | "webgpu",
  xml: string,
) {
  const model = instantiateCollada(
    await createColladaSceneLoader().load(new Response(xml), "optics.dae"),
  );
  registerStandardPipeline();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 48;
  const target = new RenderTarget({ width: 48, height: 48 });
  async function sample(camera: number, emitters: number[]) {
    model.lights.forEach((light, i) => (light.visible = emitters.includes(i)));
    const lens = model.cameras[camera];
    lens.updateProjectionMatrix();
    resolveWorldTransforms(model.scene);
    const view = createFullscreenViewport(lens);
    view.clearColor = [0, 0, 0, 1];
    renderer.render(model.scene, [view], undefined, target);
    const rgba = new Uint8Array(await renderer.readPixels(target));
    return {
      center: Array.from(
        rgba.subarray((24 * 48 + 24) * 4, (24 * 48 + 24) * 4 + 3),
      ),
      lit: rgba.filter((v, i) => i % 4 === 0 && v > 20).length,
    };
  }
  try {
    await renderer.initialize({ canvas });
    renderer.resize(48, 48);
    return {
      dark: await sample(0, []),
      sun: await sample(0, [0]),
      ambient: await sample(0, [1]),
      both: await sample(0, [1, 2]),
      point: await sample(0, [3]),
      spot: await sample(0, [4]),
      perspective: await sample(1, [0]),
      offscreen: await sample(2, [0]),
    };
  } finally {
    target.dispose();
    renderer.dispose();
    model.dispose();
  }
}
