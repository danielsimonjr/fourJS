import { TransformGizmo } from "fourJS";
import { PointerInput, TransformControls } from "@fourjs/input";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  Group,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

async function probe(gpu: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  canvas.style.width = canvas.style.height = "96px";
  document.body.append(canvas);
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 20,
  });
  camera.position.set(0, 0, 4);
  const object = new Group(),
    scene = new Scene();
  const controls = new TransformControls(camera).attach(object);
  const input = new PointerInput(canvas, {
    camera,
    pickables: () => gizmo.pickables,
  });
  const gizmo: TransformGizmo = new TransformGizmo(controls, input, 0.6);
  scene.add(object, gizmo, camera);
  const target = new RenderTarget({ width: 96, height: 96 });
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  async function read() {
    gizmo.update();
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const pixels = new Uint8Array(await renderer.readPixels(target));
    let red = 0,
      green = 0,
      sumX = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] > 180 && pixels[i + 1] < 128 && pixels[i + 2] < 128) {
        red++;
        sumX += (i / 4) % 96;
      }
      if (pixels[i + 1] > 180 && pixels[i] < 128 && pixels[i + 2] < 128)
        green++;
    }
    return { red, green, centerX: sumX / red };
  }
  try {
    const before = await read();
    const rect = canvas.getBoundingClientRect();
    for (const [kind, x] of [
      ["pointerdown", 0.42],
      ["pointermove", 0.67],
      ["pointerup", 0.67],
    ] as const) {
      canvas.dispatchEvent(
        new PointerEvent(kind, {
          clientX: rect.left + ((1 + x) * rect.width) / 2,
          clientY: rect.top + rect.height / 2,
          pointerId: 5,
        }),
      );
    }
    const after = await read();
    controls.options.mode = "rotate";
    const rings = await read();
    return { before, after, rings, x: object.position.x, y: object.position.y };
  } finally {
    gizmo.dispose();
    controls.dispose();
    input.dispose();
    target.dispose();
    renderer.dispose();
    canvas.remove();
  }
}
declare global {
  interface Window {
    transformGizmoProbe: typeof probe;
  }
}
window.transformGizmoProbe = probe;
document.body.dataset.transformGizmo = "ready";
