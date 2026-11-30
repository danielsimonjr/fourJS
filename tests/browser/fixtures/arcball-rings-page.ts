import { ArcballControls, ArcballGizmo } from "fourJS";
import { Vector3 } from "@fourjs/math";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
async function ringPixels(gpu: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  canvas.style.width = canvas.style.height = "96px";
  document.body.append(canvas);
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const c = new OrthographicCamera({ left: -1, right: 1, bottom: -1, top: 1 });
  c.position.set(0, 0, 4);
  const controls = new ArcballControls(c, () => []),
    gizmo = new ArcballGizmo(controls),
    scene = new Scene();
  // A fixed observation camera reveals the gizmo's world-space motion after the controlled view refocuses.
  const observer = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
  });
  observer.position.z = 4;
  scene.add(gizmo, c, observer);
  const target = new RenderTarget({ width: 96, height: 96 });
  const view = {
    ...createFullscreenViewport(observer),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  async function capture() {
    gizmo.update();
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const pixels = new Uint8Array(await renderer.readPixels(target));
    const counts = [0, 0, 0];
    let blueX = 0;
    for (let i = 0; i < pixels.length; i += 4)
      for (let k = 0; k < 3; k++) {
        if (
          pixels[i + k] > 40 &&
          pixels[i + k] > pixels[i + ((k + 1) % 3)] * 1.5 &&
          pixels[i + k] > pixels[i + ((k + 2) % 3)] * 1.5
        ) {
          counts[k]++;
          if (k === 2) blueX += (i / 4) % 96;
        }
      }
    return { counts, blueX: counts[2] ? blueX / counts[2] : 0 };
  }
  try {
    const initial = await capture();
    controls.enableZoom = false;
    controls.focus(new Vector3(0.25, 0, 0));
    const shifted = await capture();
    gizmo.visible = false;
    return { initial, shifted, hidden: await capture() };
  } finally {
    gizmo.dispose();
    controls.dispose();
    target.dispose();
    renderer.dispose();
    canvas.remove();
  }
}
declare global {
  interface Window {
    arcballRingPixels: typeof ringPixels;
  }
}
window.arcballRingPixels = ringPixels;
document.body.dataset.arcballRings = "ready";
