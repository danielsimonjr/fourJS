import * as F from "fourJS/compat/webgpu";
import * as T from "fourJS/compat/tsl";
import { Line2 } from "fourJS/compat/addons/lines/Line2.js";
import { LineGeometry } from "fourJS/compat/addons/lines/LineGeometry.js";
import { LineMaterial } from "fourJS/compat/addons/lines/LineMaterial.js";
import { LineSegments2 } from "fourJS/compat/addons/lines/webgpu/LineSegments2.js";
import { LineSegmentsGeometry } from "fourJS/compat/addons/lines/LineSegmentsGeometry.js";

function sample(frame: Uint8Array, x: number, y = 32) {
  const i = (y * 64 + x) * 4;
  return Array.from(frame.subarray(i, i + 3));
}
function height(frame: Uint8Array, column = 32) {
  let n = 0;
  for (let y = 0; y < 64; y++)
    if (sample(frame, column, y).some((v) => v > 127)) n++;
  return n;
}

async function draw(gpu: boolean) {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const target = new F.RenderTarget(64, 64);
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const perspective = new F.PerspectiveCamera(90, 1, 0.1, 10);
  perspective.position.z = 2;
  const scene = new F.Scene();
  const line = new Line2(
    new LineGeometry().setPositions([-0.5, 0, 0, 0.5, 0, 0]),
    new LineMaterial({ color: 0x00ff00, linewidth: 8 }),
  );
  const width = T.uniform(4);
  const phase = T.uniform(0);
  const material = new F.Line2NodeMaterial({
    lineWidthNode: width,
    dashOffsetNode: phase,
    dashed: true,
    dashSize: 0.25,
    gapSize: 0.25,
    vertexColors: true,
  });
  const segments = new LineSegments2(
    new LineSegmentsGeometry()
      .setPositions([-0.5, 0, 0, 0.5, 0, 0, -0.5, 0.5, 0, 0.5, 0.5, 0])
      .setColors([1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1]),
    material,
  );
  const pixels = async (
    view: F.PerspectiveCamera | F.OrthographicCamera = camera,
  ) => {
    renderer.render(scene, view);
    return (await renderer.readRenderTargetPixelsAsync(
      target,
      0,
      0,
      64,
      64,
    )) as Uint8Array;
  };
  try {
    await renderer.init();
    renderer.setPixelRatio(2);
    renderer.setSize(128, 128, false);
    renderer.setRenderTarget(target);
    scene.add(line);
    const solid = await pixels();
    const caps = [
      sample(solid, 11),
      sample(solid, 12),
      sample(solid, 12, 28),
      sample(solid, 51),
      sample(solid, 52),
    ];
    const fixed = height(await pixels(perspective));
    line.material.linewidth = 4;
    const thin = height(await pixels());
    line.material.worldUnits = true;
    line.material.linewidth = 0.25;
    const far = height(await pixels(perspective));
    perspective.position.z = 1;
    const near = height(await pixels(perspective));
    line.material.worldUnits = false;
    line.material.linewidth = 4;
    perspective.viewport = new F.Vector4(0, 0, 32, 32);
    const eye = height(await pixels(new F.ArrayCamera([perspective])), 16);
    perspective.viewport = undefined;
    line.geometry.setPositions([-0.5, 0, 0, 0.5, 0, 1.2]);
    const clipped = height(await pixels(perspective));
    line.geometry.setPositions([-0.5, 0, 1, 0.5, 0, 2]);
    const hidden = height(await pixels(perspective));
    scene.remove(line);
    scene.add(segments);
    const first = await pixels();
    phase.value = 0.25;
    width.value = 8;
    const shifted = await pixels();
    const pattern = (frame: Uint8Array) => [
      sample(frame, 20),
      sample(frame, 28),
      sample(frame, 36, 48),
      sample(frame, 44, 48),
    ];
    segments.geometry.instanceCount = 1;
    const single = await pixels();
    segments.geometry.setColors([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
    material.dashed = false;
    const gradient = await pixels();
    return {
      gradient: [16, 31, 47].map((x) => sample(gradient, x)),
      solid: height(solid),
      caps,
      fixed,
      thin,
      far,
      near,
      eye,
      clipped,
      hidden,
      first: pattern(first),
      shifted: pattern(shifted),
      height: [height(first, 20), height(shifted, 28)],
      single: pattern(single),
    };
  } finally {
    for (const item of [line, segments]) {
      item.native.dispose();
      item.geometry.dispose();
      item.material.dispose();
    }
    target.dispose();
    renderer.dispose();
  }
}

declare global {
  interface Window {
    probeWideLines: typeof draw;
  }
}
window.probeWideLines = draw;
document.body.dataset.wideLines = "ready";
