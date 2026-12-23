import { parseThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/group-render-order-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.groupOrderFrames = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(4, 1);
  const target = new RenderTarget({ width: 4, height: 1 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 3;
  // Object3D does not establish a sorting scope.
  const imported = parseThreeObject(r187("toJSON")),
    scene = imported.root;
  const ids = r187("ids");
  const node = (name) => imported.nodes.get(ids[name]);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1],
  };
  scene.add(camera);
  const rows = [];
  async function frame() {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const actual = Array.from(
      new Uint8Array(await renderer.readPixels(target)),
    ).slice(0, 16);
    const expected = r187("expected");
    rows.push({ actual, expected });
  }
  try {
    await frame(); // blue, green, red
    node("group").groupRenderOrder = -4;
    await frame(); // red, blue, green
    node("nested").groupRenderOrder = -6;
    await frame(); // green, red, blue
    scene.add(node("holder"));
    await frame();
    node("blue").renderOrder = -10;
    await frame(); // green, blue, red
    node("group").remove(node("nested"));
    await frame(); // blue, red
    return rows;
  } finally {
    imported.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.groupOrder = "ready";
