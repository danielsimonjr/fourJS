import { ViewHelper } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import * as THREE from "three";
import { ViewHelper as ReferenceHelper } from "three/addons/helpers/ViewHelper.js";

async function probe(gpu: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 200;
  canvas.style.cssText = "width:320px;height:200px";
  document.body.append(canvas);
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas });
  const target = new RenderTarget({ width: 320, height: 200 }),
    c = new PerspectiveCamera(),
    helper = new ViewHelper(c, canvas);
  const refCam = new THREE.PerspectiveCamera(),
    ref = new ReferenceHelper(refCam, canvas);
  const threeRenderer = new THREE.WebGLRenderer({
    canvas: document.createElement("canvas"),
  });
  const scene = new Scene();
  c.position.z = 5;
  refCam.position.z = 5;
  try {
    r.render(
      scene,
      [{ ...createFullscreenViewport(c), clearColor: [0.1, 0.1, 0.1, 1] }],
      undefined,
      target,
    );
    helper.render(r, target);
    ref.render(threeRenderer);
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
    const rect = canvas.getBoundingClientRect(),
      e = new PointerEvent("pointerup", {
        clientX: rect.left + 288,
        clientY: rect.top + 136,
      });
    const hit = helper.handleClick(e),
      refHit = ref.handleClick(e);
    let maxError = 0;
    for (const dt of [0.02, 0.08, 0.04, 0.2]) {
      if (ref.animating) ref.update(dt);
      helper.update(dt);
      maxError = Math.max(
        maxError,
        ...c.position
          .toArray()
          .map((value, i) => Math.abs(value - refCam.position.toArray()[i])),
        ...[c.rotation.x, c.rotation.y, c.rotation.z, c.rotation.w].map(
          (value, i) => Math.abs(value - refCam.quaternion.toArray()[i]),
        ),
      );
    }
    let axisHits = 0;
    for (const axis of [
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(-1, 0, 0),
      new THREE.Vector3(0, -1, 0),
      new THREE.Vector3(0, 0, -1),
    ]) {
      c.position.set(4, 4, 4);
      c.lookAt(helper.center);
      refCam.position.set(4, 4, 4);
      refCam.lookAt(ref.center);
      helper.render(r, target);
      ref.render(threeRenderer);
      const local = axis
        .clone()
        .applyQuaternion(refCam.quaternion.clone().invert());
      const event = new PointerEvent("pointerup", {
        clientX: rect.left + 256 + 32 * local.x,
        clientY: rect.top + 136 - 32 * local.y,
      });
      if (helper.handleClick(event) && ref.handleClick(event)) axisHits++;
      helper.update(1);
      ref.update(1);
      maxError = Math.max(
        maxError,
        ...c.position
          .toArray()
          .map((v, i) => Math.abs(v - refCam.position.toArray()[i])),
      );
      if (refCam.position.clone().normalize().distanceTo(axis) > 0.001)
        throw Error("Reference selected a different axis");
    }
    return {
      background,
      xColor,
      yColor,
      zColor,
      hit,
      refHit,
      maxError,
      axisHits,
      glyphPixels,
    };
  } finally {
    ref.dispose();
    threeRenderer.dispose();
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
