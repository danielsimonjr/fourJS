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
import {
  vec3,
  vec4,
  uniform,
  uv,
  texture3D,
  texture3DLevel,
  sampler,
  wgslFn,
} from "three/tsl";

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
  const normalColor = b.vec4(
    normal.multiply(0.5).add(0.5),
    b
      .sampler("field", undefined, "3d")
      .swizzle("x")
      .add(b.sampler("field", p, "3d").level(0).swizzle("y"))
      .multiply(0.5),
  );
  const tbase = uniform(new T.Vector3()),
    tspan = uniform(0);
  const tp = tbase.add(vec3(uv().x.mul(tspan), 0, 0));
  const centered = new T.Texture3DNode(tm);
  const color = new T.MeshBasicNodeMaterial();
  const referenceNormal = vec4(
    texture3D(tm).normal(tp).mul(0.5).add(0.5),
    centered.r.add(texture3DLevel(tm, tp, 0).g).mul(0.5),
  );
  const nearestMap = new Texture({
    ...map.source,
    filter: "nearest",
    wrap: "repeat",
  });
  // A WebGPU sampler binding supplies state independently of its texture's texels.
  const nearestRef = new T.Data3DTexture(
    gpu ? new Uint8Array(data.length) : data,
    side,
    side,
    side,
  );
  nearestRef.format = T.RGBAFormat;
  nearestRef.magFilter = T.NearestFilter;
  // r187 emits a sampler binding for nearest-mip filtering. Only level zero is sampled.
  nearestRef.minFilter = gpu ? T.NearestMipmapNearestFilter : T.NearestFilter;
  nearestRef.wrapS = nearestRef.wrapT = nearestRef.wrapR = T.RepeatWrapping;
  nearestRef.needsUpdate = true;
  const linear = b.sampler("field", p, "3d");
  const nearest = b.sampler("nearest", p, "3d");
  const samplerColor = b.vec4(linear.swizzle("x"), nearest.swizzle("xy"), 1);
  b.output.color = b
    .uniform("showSamplers", "float")
    .compare(">", 0)
    .choose(samplerColor, normalColor);
  const sample =
    wgslFn(`fn sampleVolume(image: texture_3d<f32>, state: sampler, p: vec3f) -> vec4f {
      return textureSampleLevel(image, state, p, 0.0);
    }`);
  const linearSample = gpu
    ? sample({ image: centered, state: sampler(centered), p: tp })
    : texture3D(tm, tp);
  const nearestSample = gpu
    ? sample({ image: centered, state: sampler(texture3D(nearestRef)), p: tp })
    : texture3D(nearestRef, tp);
  const showSamplers = uniform(0);
  color.fragmentNode = showSamplers
    .greaterThan(0)
    .select(vec4(linearSample.r, nearestSample.rg, 1), referenceNormal);
  const material = b.build({
    textures: { field: map, nearest: nearestMap },
  });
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
    const samples = [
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
      [[-0.25, 0.37, 1.2], 1.5, 1],
      [[0.14, -0.2, 0.65], 0.8, 1],
    ];
    for (const [coord, extent, compareSamplers = 0] of samples) {
      material.setUniform("showSamplers", compareSamplers);
      showSamplers.value = compareSamplers;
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
    nearestMap.dispose();
    nearestRef.dispose();
    tr.dispose();
    await ref.dispose();
  }
};
document.body.dataset.volumeNormal = "ready";
