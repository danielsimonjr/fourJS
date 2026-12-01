import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, shaderVolumeNormal } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import { vec3, vec4, uniform, uv, texture3D, texture3DLevel } from "three/tsl";

window.volumeNormalProbe = async function (gpu) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    forceWebGL: !gpu,
    canvas: document.createElement("canvas"),
  });
  await ref.init();
  const width = 8,
    side = 12;
  const data = new Uint8Array(side ** 3 * 4);
  for (let z = 0; z < side; z++)
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const i = (x + side * (y + side * z)) * 4;
        data.set(
          [
            24 +
              3 * x +
              5 * y +
              z +
              Math.floor((x * y) / 3) -
              Math.floor((z * y) / 4),
            12 * z,
            16 * y,
            255,
          ],
          i,
        );
      }
  const map = new Texture({
    dimension: "3d",
    width: side,
    height: side,
    depth: side,
    filter: "linear",
    role: "data",
    data,
  });
  const tm = new T.Data3DTexture(data, side, side, side);
  tm.format = T.RGBAFormat;
  tm.minFilter = tm.magFilter = T.LinearFilter;
  tm.needsUpdate = true;
  const b = new NodeMaterialBuilder();
  const base = b.uniform("base", "vec3"),
    span = b.uniform("span", "float");
  const p = base.add(b.vec3(b.uv().swizzle("x").multiply(span), 0, 0));
  const normal = shaderVolumeNormal(b, "field", p);
  b.output.color = b.vec4(
    normal.multiply(0.5).add(0.5),
    b
      .sampler("field", undefined, "3d")
      .swizzle("x")
      .add(b.sampler("field", p, "3d").level(0).swizzle("y"))
      .multiply(0.5),
  );
  const material = b.build({ textures: { field: map } });
  const tbase = uniform(new T.Vector3()),
    tspan = uniform(0);
  const tp = tbase.add(vec3(uv().x.mul(tspan), 0, 0));
  const color = new T.MeshBasicNodeMaterial();
  color.fragmentNode = vec4(
    texture3D(tm).normal(tp).mul(0.5).add(0.5),
    texture3D(tm)
      .r.add(texture3DLevel(tm, tp, 0).g)
      .mul(0.5),
  );
  const geo = planeGeometry({ width: 2, height: 2 }),
    tg = new T.PlaneGeometry(2, 2);
  const scene = new Scene(),
    ts = new T.Scene();
  scene.add(new Mesh(geo, material));
  ts.add(new T.Mesh(tg, color));
  resolveWorldTransforms(scene);
  const c = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    tc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  c.position.z = tc.position.z = 2;
  const view = createFullscreenViewport(c),
    rt = new RenderTarget({ width, height: 1 }),
    tr = new T.RenderTarget(width, 1);
  ref.setSize(width, 1);
  ref.setRenderTarget(tr);
  const frames = [];
  try {
    for (const [coord, extent] of [
      [[0.09, 0.28, 0.48], 0.8],
      [[0.12, 0.83, 0.67], 0.74],
      [[0, 0, 0], 0],
      [[0.4, 0, 0], 0],
      [[1, 1, 0], 0],
      [[1, 1, 1], 0],
      [[0.5, 1, 1], 0],
      [[0.5, 0.5, 1], 0],
      [[0.00005, 1, 1], 0],
      [[0.99995, 0.2, 0.7], 0],
    ]) {
      material.setUniform("base", coord);
      material.setUniform("span", extent);
      tbase.value.fromArray(coord);
      tspan.value = extent;
      native.render(scene, [view], undefined, rt);
      ref.render(ts, tc);
      frames.push({
        actual: [...new Uint8Array(await native.readPixels(rt))],
        expected: [
          ...(await ref.readRenderTargetPixelsAsync(tr, 0, 0, width, 1)),
        ],
      });
    }
    return frames;
  } finally {
    material.dispose();
    geo.dispose();
    map.dispose();
    rt.dispose();
    native.dispose();
    color.dispose();
    tg.dispose();
    tm.dispose();
    tr.dispose();
    await ref.dispose();
  }
};
document.body.dataset.volumeNormal = "ready";
