import { ViewHelper } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/view-helper-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const STEPS = [0.02, 0.08, 0.04, 0.2];

function helperCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 200;
  canvas.style.cssText = "width:320px;height:200px";
  document.body.append(canvas);
  return canvas;
}

/** A click that is x and y pixels away from the widget's center. */
function widgetClick(canvas: HTMLCanvasElement, x: number, y: number) {
  const rect = canvas.getBoundingClientRect();
  return new PointerEvent("pointerup", {
    clientX: rect.left + 256 + x,
    clientY: rect.top + 136 + y,
  });
}

interface ReferenceOrbit {
  hit: boolean;
  poses: { position: number[]; quaternion: number[] }[];
  axes: { x: number; y: number; hit: boolean; position: number[] }[];
}

async function probe(gpu: boolean) {
  const reference: ReferenceOrbit = recorded("orbit");
  const canvas = helperCanvas();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas });
  const target = new RenderTarget({ width: 320, height: 200 }),
    c = new PerspectiveCamera(),
    helper = new ViewHelper(c, canvas);
  const scene = new Scene();
  c.position.z = 5;
  try {
    r.render(
      scene,
      [{ ...createFullscreenViewport(c), clearColor: [0.1, 0.1, 0.1, 1] }],
      undefined,
      target,
    );
    helper.render(r, target);
    const pixels = new Uint8Array(await r.readPixels(target));
    const color = (x: number, y: number) =>
      Array.from(pixels.slice(4 * (y * 320 + x), 4 * (y * 320 + x) + 4));
    const background = color(10, 10),
      xColor = color(288, 64),
      yColor = color(256, 96),
      zColor = color(256, 64);
    helper.setLabels("X", "Y", "Z");
    helper.setLabelStyle("bold 30px Arial", "#000", 18);
    helper.render(r, target);
    const labeled = new Uint8Array(await r.readPixels(target));
    let glyphPixels = 0;
    for (let y = 57; y < 72; y++)
      for (let x = 281; x < 296; x++) {
        const index = 4 * (y * 320 + x);
        if (pixels[index] > 200 && labeled[index] < 90) glyphPixels++;
      }
    const hit = helper.handleClick(widgetClick(canvas, 32, 0));
    let maxError = 0;
    for (const [step, dt] of STEPS.entries()) {
      const { position, quaternion } = reference.poses[step];
      helper.update(dt);
      maxError = Math.max(
        maxError,
        ...c.position
          .toArray()
          .map((value, i) => Math.abs(value - position[i])),
        ...[c.rotation.x, c.rotation.y, c.rotation.z, c.rotation.w].map(
          (value, i) => Math.abs(value - quaternion[i]),
        ),
      );
    }
    let axisHits = 0;
    for (const axis of reference.axes) {
      c.position.set(4, 4, 4);
      c.lookAt(helper.center);
      helper.render(r, target);
      const event = widgetClick(canvas, axis.x, axis.y);
      if (helper.handleClick(event) && axis.hit) axisHits++;
      helper.update(1);
      maxError = Math.max(
        maxError,
        ...c.position.toArray().map((v, i) => Math.abs(v - axis.position[i])),
      );
    }
    return {
      background,
      xColor,
      yColor,
      zColor,
      hit,
      refHit: reference.hit,
      maxError,
      axisHits,
      glyphPixels,
    };
  } finally {
    helper.dispose();
    target.dispose();
    r.dispose();
    canvas.remove();
  }
}
declare global {
  interface Window {
    viewHelperProbe: typeof probe;
  }
}
window.viewHelperProbe = probe;
document.body.dataset.viewHelper = "ready";
