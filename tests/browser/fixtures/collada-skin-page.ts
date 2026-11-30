import { createColladaSceneLoader } from "@fourjs/assets";
import { instantiateCollada } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Read the GPU coverage of a material-bound triangle before joint, then morph deformation. */
export async function probeColladaSkin(
  backend: "webgl" | "webgpu",
  xml: string,
) {
  const asset = await createColladaSceneLoader().load(
      new Response(xml),
      "skin.dae",
    ),
    instance = instantiateCollada(asset);
  const scene = new Scene();
  scene.add(instance.scene);
  const camera = new OrthographicCamera({
    left: 0,
    right: 4,
    bottom: 0,
    top: 2,
    near: 0.1,
    far: 10,
  });
  camera.transform.position.z = 2;
  camera.updateProjectionMatrix();
  scene.add(camera);
  const viewport = createFullscreenViewport(camera),
    canvas = document.createElement("canvas");
  viewport.clearColor = [0, 0, 0, 1];
  canvas.width = 64;
  canvas.height = 32;
  registerStandardPipeline();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  renderer.resize(64, 32);
  const target = new RenderTarget({ width: 64, height: 32 });
  async function frame() {
    resolveWorldTransforms(scene);
    renderer.render(scene, [viewport], undefined, target);
    const rgba = new Uint8Array(await renderer.readPixels(target));
    let count = 0,
      left = 64;
    for (let i = 0; i < rgba.length; i += 4)
      if (rgba[i + 1] > 128 && rgba[i] < 32) {
        count++;
        left = Math.min(left, (i / 4) % 64);
      }
    return { count, left };
  }
  try {
    const rest = await frame();
    asset.nodes[0].matrix[12] = 2;
    instance.syncTransforms();
    const moved = await frame();
    instance.morphs[0].setWeights([1]);
    return [rest, moved, await frame()];
  } finally {
    target.dispose();
    renderer.dispose();
    instance.dispose();
  }
}
