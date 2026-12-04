/**
 * The page `tests/browser/path-offset.spec.ts` drives — §51's `Path.offset`
 * (the #1413a packet) painted onto a real WebGL 2 context.
 *
 * Not an example and not served: the spec bundles this file with Vite's
 * JavaScript API and injects it — `shape-paint-page.ts`'s argument, unchanged:
 * no example offsets a path at render time, so the only place the operation
 * can be proven against a real driver is a page built for it.
 *
    10| * It publishes two functions on `window`:
 *
 * ```js
 * pathOffsetProbe(join): number[]        // the packet's unit square
 * pathOffsetNotchProbe(join): number[]   // the challenger's concave notch
 * ```
 *
 * ## What only a browser can answer
 *
 * The package tests assert the offset rings' exact vertices on the CPU; what
 * a double cannot prove is that the ring a real driver rasterises is the
    20| * offset geometry and not the path it came from. The page offsets the same
 * centred unit square twice — `lineJoin: "miter"` and `lineJoin: "bevel"` —
 * fills each result as a `PathShape`, and the spec probes pixels: inside the
 * grown square but outside the original one (the offset happened), past the
 * offset boundary (it stops where it says), and in the corner region the
 * bevel chamfer cuts away but the miter square keeps (the joins are not the
 * same picture).
 *
 * The **notch** probe is the concave counterpart the packet's shapes do not
 * cover. A square with a V cut into its top edge, offset by a distance wider
 * than the V's mouth, is the one configuration where the two offset walls of
    30| * a corner cross each other. The true dilation's top is the source's top
 * plus `|d|`; anything the driver paints above that line is area no offset
 * of this shape can have, and a rasterisation is the only way to see the
 * difference between "the ring has a stray vertex" and "the fill covers it".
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

/**
 * The challenger's second scene: a 2 × 2 square from (−1, −1) to (1, 1) whose
 * top edge carries a V notch 0.5 wide and 1 deep. Offset by 1, the notch's
 * mouth is four times narrower than the band, so the two offset walls of the
 * notch cross. The true dilation's top edge is `y = 2`; the notch's own
 * crossing is at the source's apex and cannot lift that line.
 *
 * The camera is unchanged (100 px per unit, view ±1.5), so this shape needs
 * its own camera at the same scale with a taller view. It renders into the
 * same canvas only when its probe is called, so the two probes never share a
 * frame.
 */
const notchBase = new Path()
  .moveTo(-1, -1)
  .lineTo(1, -1)
  .lineTo(1, 1)
  .lineTo(0.25, 1)
  .lineTo(0, 0)
  .lineTo(-0.25, 1)
  .lineTo(-1, 1)
  .close();

const notchOffsets = {
  miter: notchBase.offset(1, { lineJoin: "miter" }),
  bevel: notchBase.offset(1, { lineJoin: "bevel" }),
  round: notchBase.offset(1, { lineJoin: "round", tolerance: 0.002 }),
};

const notchShape = new PathShape({
  path: notchOffsets.bevel,
  material: new UnlitMaterial({ color: FILL }),
});

/** A third scene, so the notch is rendered on its own. */
const notchScene = new Scene();
notchScene.add(notchShape);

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

/** Half-extents of the notch camera's view: the dilation reaches y = 2.5. */
const NOTCH_VIEW_HALF = 3;

const notchCamera = new OrthographicCamera({
  left: -NOTCH_VIEW_HALF,
  right: NOTCH_VIEW_HALF,
  bottom: -NOTCH_VIEW_HALF,
  top: NOTCH_VIEW_HALF,
  near: 0.1,
  far: 10,
});
notchCamera.transform.position.set(0, 0, 5);
notchCamera.updateProjectionMatrix();
resolveWorldTransforms(notchCamera);
const notchViews = [
  { ...createFullscreenViewport(notchCamera), clearColor: [0, 0, 0, 1] },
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
  window.pathOffsetNotchProbe = (join) => {
    notchShape.path = notchOffsets[join];
    resolveWorldTransforms(notchScene);
    renderer.render(notchScene, notchViews);
    const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
    gl?.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return Array.from(pixels);
  };
  document.body.dataset["pathOffsetReady"] = "1";
});
