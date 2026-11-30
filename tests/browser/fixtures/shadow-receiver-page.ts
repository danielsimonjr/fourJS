import { planeGeometry } from "@fourjs/geometry";
import { ShadowMaterial, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer, registerShadowPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Composites the shadow of a hidden half-width caster over a colored background. */
export async function probeShadowReceiver(
  backend: "webgl" | "webgpu",
  reversedDepthBuffer = false,
) {
  registerShadowPipeline();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas, reversedDepthBuffer });
  renderer.resize(16, 16);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.transform.position.z = 2;
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const geometry = planeGeometry({ width: 2, height: 2 }),
    small = planeGeometry({ width: 1, height: 2 });
  const catcher = new ShadowMaterial({ opacity: 0.5 }),
    casterMat = new UnlitMaterial({
      shadowSide: "double",
      colorWrite: false,
      depthWrite: false,
    });
  const receiver = new Mesh(geometry, catcher),
    caster = new Mesh(small, casterMat);
  caster.position.set(-0.5, 0, 0.4);
  receiver.castShadow = false;
  const sun = new DirectionalLight({
    castShadow: true,
    shadow: { extent: 2, mapSize: 64, far: 10 },
  });
  sun.position.z = 2;
  const target = new RenderTarget({ width: 16, height: 16 });
  const scene = new Scene();
  scene.add(receiver, caster, sun);
  const sample = async (alpha = 1) => {
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [{ ...view, clearColor: [0.25, 0.5, 1, alpha] }],
      undefined,
      target,
    );
    const data = new Uint8Array(await renderer.readPixels(target));
    return [3, 12].map((x) =>
      Array.from(data.slice((8 * 16 + x) * 4, (8 * 16 + x) * 4 + 4)),
    );
  };
  try {
    const half = await sample();
    const transparent = await sample(0);
    catcher.opacity = 1;
    catcher.setColor(1, 0, 0);
    const tint = await sample();
    receiver.receiveShadow = false;
    const disabled = await sample();
    receiver.receiveShadow = true;
    scene.remove(sun);
    const noLight = await sample();
    return { half, transparent, tint, disabled, noLight };
  } finally {
    target.dispose();
    catcher.dispose();
    casterMat.dispose();
    small.dispose();
    geometry.dispose();
    renderer.dispose();
  }
}
