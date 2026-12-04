/**
 * The page `tests/browser/path-bowtie.spec.ts` drives — §51's fill rules on a
 * **crossing** contour, painted onto a real WebGL 2 context (the #1413b packet).
 *
 * Not an example and not served: the spec bundles this file with Vite's
 * JavaScript API and injects it — the `path-offset-page.mjs` argument,
 * unchanged: no example draws a self-crossing path, so the only place the
 * fill-rule answer can be proven against a real driver is a page built for it.
 *
 * It publishes one function on `window`:
 *
 * ```js
 * pathBowtieProbe(rule): number[]   // "nonzero" | "even-odd"
 * ```
 *
 * ## What only a browser can answer
 *
 * The package test asserts the pentagram's areas on the CPU. What a double
 * cannot show is that the geometry a real driver rasterises carries the
 * **centre pentagon as a hole under even-odd** and fills it under nonzero. The
 * page fills one pentagram, drawn as a single self-crossing contour, in red on a
 * black clear at 100 device pixels per unit. The spec probes the centre pixel:
 * painted under nonzero, clear under even-odd, with the five tips painted under
 * both — which is the one picture that distinguishes the two rules.
 *
 * The bowtie's own probe is the plan's correcting fixture: both of its lobes are
 * painted under **both** rules, and the concave waists beside the crossing are
 * clear under both. A page that filled nothing, or filled the whole quad, fails
 * on those rows.
 *
 * No r187 renderer takes part: the packet credits no `three/tsl` export. The
 * r187 anchors this packet cites (`ShapeUtils.area`, `ShapePath.toShapes`) run in
 * the package test.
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

/** The fill the probe shapes wear — restated in the spec. */
const FILL = [1, 0, 0, 1];

const canvas = document.createElement("canvas");
canvas.width = WIDTH;
canvas.height = HEIGHT;
canvas.id = "path-bowtie-canvas";
document.body.append(canvas);

const scene = new Scene();

/**
 * The regular pentagram as one self-crossing contour: five tips, each edge
 * jumping two vertices, so the contour winds twice about the centre pentagon.
 */
function pentagram(fillRule) {
  const points = Array.from({ length: 5 }, (_, i) => {
    const angle = Math.PI / 2 + (i * 4 * Math.PI) / 5;
    return { x: Math.cos(angle), y: Math.sin(angle) };
  });
  const path = new Path({ fillRule });
  path.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) {
    path.lineTo(points[i].x, points[i].y);
  }
  return path.close();
}

/** The plan's bowtie — one contour whose two lobes wind +1 and −1. */
function bowtie(fillRule) {
  return new Path({ fillRule })
    .moveTo(0, 0)
    .lineTo(1, 1)
    .lineTo(0, 1)
    .lineTo(1, 0)
    .close();
}

/**
 * The shape under test, centred on the origin at the camera's scale. A
 * pentagram's circumradius is 1, so it fills the ±1 view comfortably; the
 * bowtie is moved to the origin and grown to ±0.5 so both probes share one
 * camera.
 */
const pentagramShape = new PathShape({
  path: pentagram("nonzero"),
  material: new UnlitMaterial({ color: FILL }),
});
scene.add(pentagramShape);

const bowtieShape = new PathShape({
  path: bowtie("nonzero"),
  material: new UnlitMaterial({ color: FILL }),
});

const bowtieScene = new Scene();
bowtieScene.add(bowtieShape);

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
  window.pathBowtieProbe = (rule) => {
    // A fresh path per rule: `PathShape.path`'s setter marks the shape dirty, so
    // the rebuild reads the new fill rule.
    pentagramShape.path = pentagram(rule);
    resolveWorldTransforms(scene);
    renderer.render(scene, views);
    const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
    // Read back inside the same task, before the compositor sees the surface —
    // the `preserveDrawingBuffer`-free idiom every fixture uses.
    gl?.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return Array.from(pixels);
  };
  window.pathBowtieLobeProbe = (rule) => {
    bowtieShape.path = bowtie(rule);
    resolveWorldTransforms(bowtieScene);
    renderer.render(bowtieScene, views);
    const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
    gl?.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return Array.from(pixels);
  };
  document.body.dataset["pathBowtieReady"] = "1";
});
