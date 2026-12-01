import { parseThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";

window.groupOrderFrames = async (gpu) => {
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(4, 1);
  const ref = new T.WebGPURenderer({ forceWebGL: !gpu });
  await ref.init();
  ref.setSize(4, 1);
  const target = new RenderTarget({ width: 4, height: 1 }),
    rt = new T.RenderTarget(4, 1);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  const rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 3;
  const reference = new T.Scene(),
    group = new T.Group(),
    holder = new T.Object3D(),
    nested = new T.Group();
  const geometry = new T.PlaneGeometry(2, 2);
  const materials = [0xff0000, 0x00ff00, 0x0000ff].map(
    (color) =>
      new T.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.5,
        depthTest: false,
        depthWrite: false,
      }),
  );
  const [red, green, blue] = materials.map((m) => new T.Mesh(geometry, m));
  red.renderOrder = -5;
  green.renderOrder = 4;
  blue.renderOrder = 2;
  group.renderOrder = 8;
  holder.renderOrder = 100; // Object3D does not establish a sorting scope.
  holder.add(red);
  nested.add(green);
  group.add(holder, nested);
  reference.add(group, blue);
  const imported = parseThreeObject(reference.toJSON()),
    scene = imported.root;
  const node = (object) => imported.nodes.get(object.uuid);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1],
  };
  scene.add(camera);
  ref.setClearColor(0, 1);
  ref.setRenderTarget(rt);
  const rows = [];
  async function frame() {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    ref.render(reference, rc);
    const actual = Array.from(
      new Uint8Array(await renderer.readPixels(target)),
    ).slice(0, 16);
    const expected = Array.from(
      await ref.readRenderTargetPixelsAsync(rt, 0, 0, 4, 1),
    ).slice(0, 16);
    rows.push({ actual, expected });
  }
  try {
    await frame(); // blue, green, red
    node(group).groupRenderOrder = group.renderOrder = -4;
    await frame(); // red, blue, green
    node(nested).groupRenderOrder = nested.renderOrder = -6;
    await frame(); // green, red, blue
    reference.add(holder);
    scene.add(node(holder));
    await frame();
    node(blue).renderOrder = blue.renderOrder = -10;
    await frame(); // green, blue, red
    group.remove(nested);
    node(group).remove(node(nested));
    await frame(); // blue, red
    return rows;
  } finally {
    imported.dispose();
    geometry.dispose();
    materials.forEach((m) => m.dispose());
    target.dispose();
    rt.dispose();
    renderer.dispose();
    ref.dispose();
  }
};
document.body.dataset.groupOrder = "ready";
