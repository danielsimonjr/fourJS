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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/volume-normal-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.volumeNormalProbe = async function (gpu) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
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
  const nearestMap = new Texture({
    ...map.source,
    filter: "nearest",
    wrap: "repeat",
  });
  const linear = b.sampler("field", p, "3d");
  const nearest = b.sampler("nearest", p, "3d");
  const samplerColor = b.vec4(linear.swizzle("x"), nearest.swizzle("xy"), 1);
  b.output.color = b
    .uniform("showSamplers", "float")
    .compare(">", 0)
    .choose(samplerColor, normalColor);
  const material = b.build({
    textures: { field: map, nearest: nearestMap },
  });
  const geo = planeGeometry({ width: 2, height: 2 });
  const scene = new Scene();
  scene.add(new Mesh(geo, material));
  resolveWorldTransforms(scene);
  const c = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  c.position.z = 2;
  const view = createFullscreenViewport(c),
    rt = new RenderTarget({ width, height: 1 });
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
      material.setUniform("base", coord);
      material.setUniform("span", extent);
      native.render(scene, [view], undefined, rt);
      frames.push({
        actual: [...new Uint8Array(await native.readPixels(rt))],
        expected: r187("expected"),
      });
    }
    return frames;
  } finally {
    material.dispose();
    geo.dispose();
    map.dispose();
    rt.dispose();
    native.dispose();
    nearestMap.dispose();
  }
};
document.body.dataset.volumeNormal = "ready";
