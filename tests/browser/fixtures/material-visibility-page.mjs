import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerPickingPipeline as glPicking,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerPickingPipeline as gpuPicking,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/material-visibility-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compare live visibility of shared, grouped surfaces with r187's recorded pixels. */
window.materialVisibilityProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  glPicking();
  gpuPicking();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(24, 24);
  const picking = renderer.createPickingService();
  const target = new RenderTarget({ width: 24, height: 24 });
  const positions = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]),
    indices = new Uint16Array([0, 1, 2, 1, 3, 2]);
  const geometry = new BufferGeometry({ positions, indices });
  geometry.addGroup(0, 3, 0);
  geometry.addGroup(3, 3, 1);
  const mats = [
    new UnlitMaterial({ color: [1, 0, 0, 1] }),
    new UnlitMaterial({ color: [0, 1, 0, 1] }),
  ];
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  camera.position.z = 5;
  const mesh = new Mesh(geometry, mats);
  scene.add(camera, mesh);
  const override = new UnlitMaterial({ color: [0, 0, 1, 1] });
  const rows = [];
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1],
  };
  try {
    for (const [a, b, replaced] of [
      [true, true, false],
      [false, true, false],
      [false, true, true],
      [true, false, true],
      [false, false, true],
      [true, true, false],
    ]) {
      mats[0].visible = a;
      mats[1].visible = b;
      scene.overrideMaterial = replaced ? override : null;
      resolveWorldTransforms(scene);
      renderer.render(scene, [view], undefined, target);
      picking.update(scene, view);
      for (const [ndc, visible] of [
        [-0.6, a],
        [0.6, b],
      ]) {
        const hit = await picking.pick({
          viewport: view,
          ndcX: ndc,
          ndcY: ndc,
        });
        if ((hit.nodeId === mesh.id) !== visible)
          throw Error("Unexpected GPU pick for visibility " + visible);
      }
      const actual = new Uint8Array(await renderer.readPixels(target)),
        expected = r187("pixels");
      const sample = (bytes) =>
        [4, 19].flatMap((i) =>
          Array.from(bytes.slice((24 * i + i) * 4, (24 * i + i) * 4 + 3)),
        );
      rows.push([sample(actual), sample(expected)]);
    }
    return rows;
  } finally {
    picking.dispose();
    renderer.dispose();
    target.dispose();
    geometry.dispose();
    for (const m of [...mats, override]) m.dispose();
  }
};
document.body.dataset.materialVisibility = "ready";
