import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, MotionVectorPass, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
} from "@fourjs/scene";

export async function probeMotionVectors(backend: "webgl" | "webgpu") {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  const w = 16,
    h = 16;
  r.resize(w, h);
  const target = new RenderTarget({
    width: w,
    height: h,
    format: "rgba16float",
  });
  const pass = new MotionVectorPass(),
    scene = new Scene(),
    parent = new Group();
  const camera = () =>
    new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    });
  const a = camera(),
    b = camera();
  a.position.z = b.position.z = 3;
  const material = new UnlitMaterial(),
    shape = planeGeometry({ width: 1, height: 1 }),
    backdrop = planeGeometry({ width: 1.75, height: 1.75 });
  const near = new Mesh(shape, material),
    far = new Mesh(backdrop, material);
  near.position.z = 1;
  far.renderOrder = 1; // Submit the background after the foreground to exercise the depth test.
  parent.add(near);
  scene.add(a, b, far, parent);
  async function capture(c: OrthographicCamera) {
    pass.render(r, scene, c, target);
    const values = new Float32Array(await r.readPixels(target));
    return [
      [8, 8],
      [3, 5],
      [0, 15],
    ].map(([x, y]) =>
      Array.from(values.slice(4 * (w * y + x), 4 * (w * y + x) + 4)),
    );
  }
  try {
    const first = await capture(a);
    parent.position.set(0.25, -0.125, 0);
    const moved = await capture(a),
      firstB = await capture(b);
    a.position.set(0.25, 0, 3);
    const cameraMoved = await capture(a);
    parent.visible = false;
    const hidden = await capture(a);
    parent.position.set(0.25, 0, 0);
    parent.visible = true;
    const reappeared = await capture(a),
      secondB = await capture(b);
    pass.reset(a);
    parent.position.set(0, 0, 0);
    const reset = await capture(a);
    const perspective = new PerspectiveCamera({ fieldOfView: Math.PI / 2 });
    perspective.position.set(0, 0, 3);
    far.visible = false;
    scene.add(perspective);
    pass.render(r, scene, perspective, target);
    // Halving view depth doubles NDC coordinates. At pixel (11,9),
    // the previous UV offset from the center was half the current offset.
    near.position.set(0, 0, 2);
    pass.render(r, scene, perspective, target);
    const pixels = new Float32Array(await r.readPixels(target));
    const at = 4 * (w * 9 + 11);
    const expansion = Array.from(pixels.slice(at, at + 4));
    return {
      expansion,
      first,
      moved,
      firstB,
      cameraMoved,
      hidden,
      reappeared,
      secondB,
      reset,
    };
  } finally {
    pass.dispose();
    target.dispose();
    shape.dispose();
    backdrop.dispose();
    material.dispose();
    r.dispose();
  }
}
