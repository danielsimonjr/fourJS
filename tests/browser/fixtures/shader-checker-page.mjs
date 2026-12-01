import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, shaderChecker } from "@fourjs/materials";
import { Renderable, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import { checker, uniform, uv, vec2, vec4 } from "three/tsl";

/** Returns bottom-up readbacks. Red uses the default UV, green a signed transform, blue an exact cell-edge probe. */
window.checkerProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({ forceWebGL: !gpu });
  const size = 8,
    target = new RenderTarget({ width: size, height: size }),
    rt = new T.RenderTarget(size, size);
  const scene = new Scene(),
    rs = new T.Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 4,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 4);
  camera.position.z = rc.position.z = 2;
  const b = new NodeMaterialBuilder(),
    coord = b.uniform("coord", "vec2");
  b.output.color = b.vec4(
    shaderChecker(b),
    shaderChecker(b, b.uv().multiply([3, -2]).add([-1.25, 0.25])),
    shaderChecker(b, coord),
    1,
  );
  const mat = b.build({ uniforms: { coord: [0, 0] } }),
    geom = planeGeometry({ width: 2, height: 2 });
  const rm = new T.MeshBasicNodeMaterial(),
    rg = new T.PlaneGeometry(2, 2),
    point = uniform(new T.Vector2());
  rm.fragmentNode = vec4(
    checker(),
    checker(uv().mul(vec2(3, -2)).add(vec2(-1.25, 0.25))),
    checker(point),
    1,
  );
  scene.add(new Renderable(geom, mat), camera);
  rs.add(new T.Mesh(rg, rm));
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    native.resize(size, size);
    reference.setRenderTarget(rt);
    resolveWorldTransforms(scene);
    for (const xy of [
      [0, 0],
      [0.5, 0],
      [-0.5, 0],
      [-0.5001, 0],
      [-0.4999, 0],
      [1, -1],
      [-1, 0.5],
    ]) {
      mat.setUniform("coord", xy);
      point.value.set(...xy);
      native.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      reference.render(rs, rc);
      const current = new Uint8Array(await native.readPixels(target));
      const other = await reference.readRenderTargetPixelsAsync(
        rt,
        0,
        0,
        size,
        size,
      );
      const parity = (u, v) =>
        ((Math.floor(u * 2) + Math.floor(v * 2)) & 1) * 255;
      let nativeErrors = 0,
        referenceErrors = 0;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const u = (x + 0.5) / size,
            v = (y + 0.5) / size;
          const expected = [
            parity(u, v),
            parity(3 * u - 1.25, -2 * v + 0.25),
            parity(...xy),
            255,
          ];
          for (let c = 0; c < 4; c++) {
            if (current[(y * size + x) * 4 + c] !== expected[c]) nativeErrors++;
            if (
              other[((gpu ? size - 1 - y : y) * size + x) * 4 + c] !==
              expected[c]
            )
              referenceErrors++;
          }
        }
      rows.push({ xy, nativeErrors, referenceErrors });
    }
  } finally {
    native.dispose();
    reference.dispose();
    target.dispose();
    rt.dispose();
    geom.dispose();
    rg.dispose();
    mat.dispose();
    rm.dispose();
  }
  return rows;
};
document.body.dataset.shaderChecker = "ready";
