import * as T from "three";
import { WebGPURenderer } from "three/webgpu";
import { LDrawConditionalLineMaterial } from "three/addons/materials/LDrawConditionalLineMaterial.js";
import { LDrawConditionalLineMaterial as LDrawConditionalLineNodeMaterial } from "three/addons/materials/LDrawConditionalLineNodeMaterial.js";
import { createLdrawLoader } from "@fourjs/assets";
import { instantiateLdraw } from "fourJS";
import { Vector3 } from "@fourjs/math";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Compare the loaded type-5 primitive with each upstream material as the camera rotates. */
async function probe(gpu: boolean) {
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = gpu ? new WebGPURenderer() : new T.WebGLRenderer();
  if (ref instanceof WebGPURenderer) await ref.init();
  const model = instantiateLdraw(
    await createLdrawLoader().load(
      new Response("5 24 -1 0 0 1 0 0 0 1 1 0 1 -1"),
      "edge.dat",
    ),
  );
  const geom = new T.BufferGeometry();
  for (const [key, values] of Object.entries({
    position: [-1, 0, 0, 1, 0, 0],
    control0: [0, 1, 1, 0, 1, 1],
    control1: [0, 1, -1, 0, 1, -1],
    direction: [2, 0, 0, 2, 0, 0],
  }))
    geom.setAttribute(key, new T.Float32BufferAttribute(values, 3));
  const mat = gpu
    ? new LDrawConditionalLineNodeMaterial()
    : new LDrawConditionalLineMaterial();
  const scene = new Scene().add(model.scene),
    rs = new T.Scene().add(new T.LineSegments(geom, mat));
  const camera = new OrthographicCamera({
      left: -2,
      right: 2,
      top: 2,
      bottom: -2,
      near: 0.1,
      far: 20,
    }),
    rc = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 20);
  const out = new RenderTarget({ width: 64, height: 64 }),
    target = new T.WebGLRenderTarget(64, 64);
  const rows = [];
  try {
    resolveWorldTransforms(scene);
    ref.setClearColor(0, 0);
    ref.setRenderTarget(target);
    for (const angle of [0, 1.1, 0.2]) {
      const y = 5 * Math.sin(angle),
        z = 5 * Math.cos(angle);
      camera.position.set(0, y, z);
      camera.lookAt(new Vector3());
      resolveWorldTransforms(camera);
      rc.position.set(0, y, z);
      rc.lookAt(0, 0, 0);
      native.render(
        scene,
        [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 0] }],
        undefined,
        out,
      );
      ref.render(rs, rc);
      const actual = new Uint8Array(await native.readPixels(out));
      const expected =
        ref instanceof WebGPURenderer
          ? await ref.readRenderTargetPixelsAsync(target, 0, 0, 64, 64)
          : await ref.readRenderTargetPixelsAsync(
              target,
              0,
              0,
              64,
              64,
              new Uint8Array(64 * 64 * 4),
            );
      const count = (values: ArrayLike<number>) => {
        let n = 0;
        for (let i = 3; i < values.length; i += 4) if (values[i] > 0) n++;
        return n;
      };
      rows.push([count(actual), count(expected)]);
    }
    return rows;
  } finally {
    model.dispose();
    geom.dispose();
    mat.dispose();
    target.dispose();
    out.dispose();
    native.dispose();
    await ref.dispose();
  }
}
declare global {
  interface Window {
    ldrawLinesProbe: typeof probe;
  }
}
window.ldrawLinesProbe = probe;
document.body.dataset.ldrawLines = "ready";
