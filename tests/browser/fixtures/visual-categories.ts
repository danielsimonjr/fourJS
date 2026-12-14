import { Vector3 } from "@fourjs/math";
import { DebugDrawBuffer, debugDrawStreams } from "@fourjs/diagnostics";
import { Path, BufferGeometry, boxGeometry } from "@fourjs/geometry";
import { LitMaterial, UnlitMaterial } from "@fourjs/materials";
import {
  RenderTarget,
  Mesh,
  PathShape,
  Rectangle,
  Circle,
} from "@fourjs/render";
import { Canvas2dRenderer } from "@fourjs/render-canvas";
import { SvgRenderer } from "@fourjs/render-svg";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

const backend = document.body.dataset.backend;
const gpu = backend === "webgl" || backend === "webgpu";
const width = 320;
const height = 192;
const scene = new Scene();
const camera = new OrthographicCamera({
  left: -5,
  right: 5,
  top: 3,
  bottom: -3,
  near: 0.1,
  far: 40,
});
camera.position.z = 10;
camera.updateProjectionMatrix(
  backend === "webgpu" ? "zero-to-one" : "negative-one-to-one",
);
const view = createFullscreenViewport(camera);
view.clearColor = [0.06, 0.09, 0.16, 1];
const solid = new Circle({
  radius: 1.45,
  material: new UnlitMaterial({ color: [0.1, 0.65, 0.8, 1] }),
});
solid.position.set(-2.5, 0, 0);
const stroke = new PathShape({
  path: new Path()
    .moveTo(-4.4, 0.3)
    .lineTo(-3, 2.3)
    .lineTo(-1.7, 1.4)
    .lineTo(-1, 2.1),
  fill: "none",
  stroke: { width: 0.27, lineJoin: "round", lineCap: "round" },
  material: new UnlitMaterial({ color: [1, 0.78, 0.2, 1] }),
});
const glass = new Rectangle({
  width: 3.5,
  height: 1.4,
  material: new UnlitMaterial({
    transparent: true,
    color: [1, 0.12, 0.3, 0.6],
  }),
});
glass.position.set(-1.5, -0.8, 1);
scene.add(camera, solid, stroke, glass);
if (gpu) {
  const box = new Mesh(
    boxGeometry({ width: 2.1, height: 2.1, depth: 1.3 }),
    new LitMaterial({ color: [0.34, 0.92, 0.3, 1] }),
  );
  box.position.set(0.8, 0, 0);
  box.transform.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.5);
  const light = new DirectionalLight({ color: [1, 1, 1], intensity: 1 });
  light.position.set(3, 3, 4);
  scene.add(box, light);
  const mask = new Rectangle({
    width: 1.3,
    height: 3,
    material: new UnlitMaterial({ colorWrite: false }),
  });
  mask.position.set(3.4, 0, 0);
  mask.clip = true;
  mask.add(
    new Circle({
      radius: 1.2,
      material: new UnlitMaterial({ color: [0.75, 0.27, 1, 1] }),
    }),
  );
  scene.add(mask);
} else {
  const rhs = new Rectangle({
    width: 3,
    height: 2.3,
    material: new UnlitMaterial({ color: [0.6, 0.2, 0.9, 1] }),
  });
  rhs.position.set(2, 0, 0);
  scene.add(rhs);
}
const lines = new DebugDrawBuffer();
lines.addCross({ x: -2.5, y: 0, z: 2 }, 0.65, [1, 1, 1, 1]);
lines.addLine(
  { x: -2.5, y: 0, z: 2 },
  { x: -1, y: -2, z: 2 },
  [1, 0.7, 0.3, 1],
);
scene.add(
  new Mesh(
    new BufferGeometry({ ...debugDrawStreams(lines), mode: "lines" }),
    new UnlitMaterial({ vertexColors: true }),
  ),
);
resolveWorldTransforms(scene);
const canvas = document.createElement("canvas");
canvas.width = width;
canvas.height = height;
const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
const surface = backend === "svg" ? svg : canvas;
surface.id = "capture";
document.body.append(surface);
const renderer =
  backend === "svg"
    ? new SvgRenderer()
    : backend === "canvas"
      ? new Canvas2dRenderer()
      : backend === "webgpu"
        ? new WebgpuRenderer()
        : new WebglRenderer();
await renderer.initialize({ canvas: surface, stencil: true });
renderer.resize(width, height);
if (renderer instanceof WebglRenderer || renderer instanceof WebgpuRenderer) {
  // Freeze readback before the compositor recycles the swap chain image.
  const target = new RenderTarget({
    width,
    height,
    depth: true,
    stencil: true,
  });
  renderer.render(scene, [view], undefined, target);
  const raw = new Uint8ClampedArray(await renderer.readPixels(target));
  const capture = document.createElement("canvas");
  capture.width = width;
  capture.height = height;
  capture.id = "capture";
  const context = capture.getContext("2d");
  if (!context) throw new Error("Missing display context");
  const image = context.createImageData(width, height);
  const row = width * 4;
  for (let y = 0; y < height; y++) {
    image.data.set(
      raw.subarray(y * row, (y + 1) * row),
      (height - y - 1) * row,
    );
  }
  context.putImageData(image, 0, 0);
  if (new Set(raw).size < 8) throw new Error("Missing category colors");
  surface.replaceWith(capture);
  target.dispose();
  renderer.dispose();
  capture.dataset.drawn = "true";
} else {
  renderer.render(scene, [view]);
  surface.setAttribute("data-drawn", "true");
}
