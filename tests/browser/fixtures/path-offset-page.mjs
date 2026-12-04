/**
 * The page `tests/browser/path-offset.spec.ts` drives — §51's `Path.offset`
 * (the #1413a packet) painted onto a real WebGL 2 context.
 *
 * Not an example and not served: the spec bundles this file with Vite's
 * JavaScript API and injects it — `shape-paint-page.ts`'s argument, unchanged:
 * no example offsets a path at render time, so the only place the operation
 * can be proven against a real driver is a page built for it.
 *
 * It publishes exactly one function on `window`:
 *
 * ```js
 * pathOffsetProbe(join): number[] // the RGBA frame, one byte per channel
 * ```
 *
 * ## What only a browser can answer
 *
 * The package tests assert the offset rings' exact vertices on the CPU; what
 * a double cannot prove is that the ring a real driver rasterises is the
 * offset geometry and not the path it came from. The page offsets the same
 * centred unit square twice — `lineJoin: "miter"` and `lineJoin: "bevel"` —
 * fills each result as a `PathShape`, and the spec probes pixels: inside the
 * grown square but outside the original one (the offset happened), past the
 * offset boundary (it stops where it says), and in the corner region the
 * bevel chamfer cuts away but the miter square keeps (the joins are not the
 * same picture).
 *
 * No r187 renderer takes part: the packet credits no `three/tsl` export, and
 * r187 `Shape` has no offset to compare against — the r187 anchor this packet
 * cites (`ShapeUtils.isClockWise`) runs in the package test.
 */

import { Path } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { PathShape } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Canvas size the spec creates and this file reads back. */
const WIDTH = 300;
const HEIGHT = 300;

/** Half-extents of the camera's view, in world units (100 px per unit). */
const VIEW_HALF = 1.5;

/** The fill the offset shapes wear — restated in the spec. */
const FILL = [1, 0, 0, 1];

const canvas = document.createElement("canvas");
canvas.width = WIDTH;
canvas.height = HEIGHT;
canvas.id = "path-offset-canvas";
document.body.append(canvas);

const scene = new Scene();

/** The centred counter-clockwise unit square the packet offsets. */
const base = new Path()
  .moveTo(-0.5, -0.5)
  .lineTo(0.5, -0.5)
  .lineTo(0.5, 0.5)
  .lineTo(-0.5, 0.5)
  .close();

const offsets = {
  miter: base.offset(0.5, { lineJoin: "miter" }),
  bevel: base.offset(0.5, { lineJoin: "bevel" }),
};

const shape = new PathShape({
  path: offsets.miter,
  material: new UnlitMaterial({ color: FILL }),
});
scene.add(shape);

const camera = new OrthographicCamera({
  left: -VIEW_HALF,
  right: VIEW_HALF,
  bottom: -VIEW_HALF,
  top: VIEW_HALF,
  near: 0.1,
  far: 10,
});
camera.transform.position.set(0, 0, 5);
camera.updateProjectionMatrix();
resolveWorldTransforms(camera);
const views = [
  { ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] },
];

const renderer = new WebglRenderer();

void renderer.initialize({ canvas }).then(() => {
  const gl = canvas.getContext("webgl2");
  window.pathOffsetProbe = (join) => {
    // The setter marks the shape dirty; the rebuild reads the new path.
    shape.path = offsets[join];
    resolveWorldTransforms(scene);
    renderer.render(scene, views);
    const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
    // Read back inside the same task, before the compositor can see the
    // surface — the `preserveDrawingBuffer`-free idiom every fixture uses.
    gl?.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return Array.from(pixels);
  };
  document.body.dataset["pathOffsetReady"] = "1";
});
