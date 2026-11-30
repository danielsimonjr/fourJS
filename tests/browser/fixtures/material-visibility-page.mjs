import * as T from "three";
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

/** Compare live visibility of shared, grouped surfaces with a Three render list. */
window.materialVisibilityProbe = async (gpu) => {
  glPicking();
  gpuPicking();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(24, 24);
  const picking = renderer.createPickingService();
  const ref = new T.WebGLRenderer(),
    target = new RenderTarget({ width: 24, height: 24 }),
    rt = new T.WebGLRenderTarget(24, 24);
  const positions = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]),
    indices = new Uint16Array([0, 1, 2, 1, 3, 2]);
  const geometry = new BufferGeometry({ positions, indices });
  const rg = new T.BufferGeometry()
    .setAttribute("position", new T.BufferAttribute(positions, 3))
    .setIndex(new T.BufferAttribute(indices, 1));
  for (const g of [geometry, rg]) {
    g.addGroup(0, 3, 0);
    g.addGroup(3, 3, 1);
  }
  const mats = [
      new UnlitMaterial({ color: [1, 0, 0, 1] }),
      new UnlitMaterial({ color: [0, 1, 0, 1] }),
    ],
    rms = [
      new T.MeshBasicMaterial({ color: 0xff0000 }),
      new T.MeshBasicMaterial({ color: 0x00ff00 }),
    ];
  const scene = new Scene(),
    rs = new T.Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 5;
  const mesh = new Mesh(geometry, mats);
  scene.add(camera, mesh);
  rs.add(new T.Mesh(rg, rms));
  const override = new UnlitMaterial({ color: [0, 0, 1, 1] }),
    rOverride = new T.MeshBasicMaterial({ color: 0x0000ff });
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
      mats[0].visible = rms[0].visible = a;
      mats[1].visible = rms[1].visible = b;
      scene.overrideMaterial = replaced ? override : null;
      rs.overrideMaterial = replaced ? rOverride : null;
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
      ref.setRenderTarget(rt);
      ref.render(rs, rc);
      const actual = new Uint8Array(await renderer.readPixels(target)),
        expected = new Uint8Array(actual.length);
      ref.readRenderTargetPixels(rt, 0, 0, 24, 24, expected);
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
    ref.dispose();
    target.dispose();
    rt.dispose();
    geometry.dispose();
    rg.dispose();
    for (const m of [...mats, ...rms, override, rOverride]) m.dispose();
  }
};
document.body.dataset.materialVisibility = "ready";
