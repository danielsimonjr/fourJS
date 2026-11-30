import { composeUsd, createUsdLoader } from "@fourjs/assets";
import { RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerStandardPipeline,
  registerPickingPipeline as registerGlPicking,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerPickingPipeline as registerGpuPicking,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { instantiateUsd } from "fourJS";

/** Renders and picks an independently packaged, binary animated USD skeleton at two times. */
export async function probeUsdScene(
  backend: "webgl" | "webgpu",
  bytes: number[],
) {
  const instance = instantiateUsd(
    await composeUsd(
      await createUsdLoader().load(
        new Response(new Uint8Array(bytes)),
        "rig.usdz",
      ),
    ),
  );
  const mesh = instance.meshes[0];
  mesh.material.setBaseColor(0, 1, 0, 1);
  const scene = new Scene();
  scene.ambientLight.fill(1);
  scene.add(instance.scene);
  const camera = new OrthographicCamera({
    left: 0,
    right: 1,
    bottom: 0,
    top: 2,
    near: 0.1,
    far: 10,
  });
  camera.transform.position.z = 2;
  scene.add(camera);
  camera.updateProjectionMatrix();
  const view = createFullscreenViewport(camera),
    canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  registerStandardPipeline();
  registerGlPicking();
  registerGpuPicking();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas });
  renderer.resize(32, 32);
  const target = new RenderTarget({ width: 32, height: 32 }),
    picking = renderer.createPickingService();
  async function pose(time: number) {
    instance.timeline.setTime(time);
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const pixels = new Uint8Array(await renderer.readPixels(target));
    const green = pixels.filter(
      (v, i) => i % 4 === 1 && v > 100 && pixels[i - 1] < 16,
    ).length;
    picking.update(scene, view);
    const low = await picking.pick({ viewport: view, ndcX: 0.4, ndcY: -0.9 }),
      high = await picking.pick({ viewport: view, ndcX: 0.4, ndcY: 0 });
    return {
      green,
      low: low.nodeId === mesh.id,
      high: high.nodeId === mesh.id,
    };
  }
  try {
    return [await pose(0), await pose(0.5)];
  } finally {
    picking.dispose();
    target.dispose();
    renderer.dispose();
    instance.dispose();
  }
}
