import * as T from "three/webgpu";
import { parseThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Compare native imports against r187's node renderer, which decodes packed normals from sRGB. */
window.normalNodeProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({ forceWebGL: !gpu });
  await ref.init();
  const target = new RenderTarget({ width: 16, height: 16 }),
    rt = new T.RenderTarget(16, 16);
  ref.setRenderTarget(rt);
  ref.setClearColor(0, 1);
  const c = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  c.position.z = rc.position.z = 2;
  resolveWorldTransforms(c);
  const g = new T.BufferGeometry().copy(new T.PlaneGeometry(2, 2));
  const source = new T.Scene(),
    m = new T.MeshNormalNodeMaterial({ side: T.DoubleSide }),
    mesh = new T.Mesh(g, m);
  source.add(mesh);
  const samples = [];
  try {
    for (const [x, y, z, flat, roll, opacity] of [
      [0, 0, 1, false, 0, 1],
      [-0.98, 0, 0.199, false, 0, 1],
      [0.6, 0.8, 0, false, 0.75, 1],
      [0.6, 0.8, 0, true, 0.75, 1],
      [0.6, 0.8, 0, false, 0.75, 0.5],
    ]) {
      for (let i = 0; i < g.attributes.normal.count; i++)
        g.attributes.normal.setXYZ(i, x, y, z);
      g.attributes.normal.needsUpdate = true;
      m.flatShading = flat;
      m.transparent = opacity < 1;
      m.opacity = opacity;
      m.needsUpdate = true;
      c.rotation.set(0, 0, Math.sin(roll / 2), Math.cos(roll / 2));
      rc.rotation.z = roll;
      resolveWorldTransforms(c);
      const asset = parseThreeObject(source.toJSON());
      try {
        resolveWorldTransforms(asset.root);
        renderer.render(
          asset.root,
          [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        ref.render(source, rc);
        const wanted = await ref.readRenderTargetPixelsAsync(rt, 8, 8, 1, 1);
        const native = new Uint8Array(await renderer.readPixels(target));
        samples.push([
          Array.from(native.slice(4 * (8 * 16 + 8), 4 * (8 * 16 + 9))),
          Array.from(wanted.slice(0, 4)),
        ]);
      } finally {
        asset.dispose();
      }
    }
    return samples;
  } finally {
    g.dispose();
    m.dispose();
    target.dispose();
    rt.dispose();
    renderer.dispose();
    ref.dispose();
  }
};
document.body.dataset.normalNode = "ready";
