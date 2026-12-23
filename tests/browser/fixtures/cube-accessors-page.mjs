import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderParallaxCorrectNormal,
} from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import { packThreeCubeFaces } from "../../../packages/fourjs/src/three-cube-faces.js";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/cube-accessors-page.json" with { type: "json" };

const recorded = recordedPage(recording);

function makeCube(offset) {
  const size = 8;
  const faces = Array.from({ length: 6 }, (_, face) => {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        data.set(
          [
            20 + face * 31 + offset,
            17 + x * 22,
            15 + y * 23 + ((x + y) % 2) * 40,
            255,
          ],
          (y * size + x) * 4,
        );
    return { width: size, height: size, data };
  });
  const native = new Texture({
    width: size,
    height: size,
    layers: 6,
    dimension: "cube",
    data: packThreeCubeFaces(faces),
    mipmaps: true,
    filter: "nearest",
    minFilter: "nearest-mipmap-nearest",
  });
  return { native };
}

window.cubeAccessorProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const width = 9,
    height = 1;
  const target = new RenderTarget({ width, height });
  const scene = new Scene();
  const geometry = planeGeometry({ width: 8, height: 8 });
  const normal = [0.39, 0.21, Math.sqrt(1 - 0.39 ** 2 - 0.21 ** 2)];
  for (let i = 0; i < geometry.vertexCount; i++)
    geometry.normals.set(normal, i * 3);
  const cube = makeCube(0),
    other = makeCube(51),
    rows = [];
  const ortho = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  const cam = new PerspectiveCamera({
    fieldOfView: Math.PI / 3,
    aspect: 1,
    near: 0.1,
    far: 10,
  });
  ortho.position.z = cam.position.z = 2;
  cam.rotation.set(0, Math.sin(0.12), 0, Math.cos(0.12));
  try {
    for (const mode of [
      "boxDirection",
      "boxSample",
      "base",
      "class",
      "clone",
      "uniform",
      "bias",
      "reflect",
      "refract",
      "reflectVector",
      "refractVector",
      "reflectView",
      "refractView",
    ]) {
      const b = new NodeMaterialBuilder();
      const reflection = mode.startsWith("reflect");
      const automatic = reflection || mode.startsWith("refract");
      const vector = mode.endsWith("Vector") || mode.endsWith("View");
      const leveled = ["base", "class", "clone", "bias"].includes(mode);
      const boxed = mode.startsWith("box");
      if (boxed) {
        const size = [5.4, 4.2, 3.8];
        const world = b.interpolate(
          b
            .modelMatrix()
            .multiply(b.vec4(b.attribute("position"), 1))
            .swizzle("xyz"),
        );
        const ray = shaderParallaxCorrectNormal(
          b,
          b.uniform("direction", "vec3"),
          size,
          b.uniform("center", "vec3"),
          world,
        );
        if (mode === "boxDirection") {
          b.output.color = b.vec4(ray.multiply(0.15).add(0.5), 1);
        } else {
          b.output.color = b.sampler("sky", ray, "cube").level(0);
        }
      } else if (automatic) {
        if (vector) {
          const direction = b.cubeDirection(
            reflection ? undefined : 0.62,
            mode.endsWith("View") ? "view" : "world",
          );
          b.output.color = b.vec4(direction.multiply(0.5).add(0.5), 1);
        } else {
          b.output.color = b.sampler(
            "sky",
            reflection ? undefined : b.cubeDirection(0.62),
            "cube",
          );
        }
      } else {
        const direction = b.uniform("direction", "vec3");
        const spread = b.uv().swizzle("x").subtract(0.5).multiply(2.2);
        const ray = direction.add(b.vec3(spread, 0, 0));
        const sample = b.sampler("sky", ray, "cube");
        if (mode === "uniform") {
          const second = b.sampler("second", ray, "cube");
          b.output.color = b.vec4(
            sample.swizzle("x"),
            second.swizzle("x"),
            second.swizzle("y"),
            1,
          );
        } else {
          const lod = b.uniform("lod", "float");
          if (mode === "clone") {
            b.output.color = sample.level(lod);
          } else if (mode === "class") {
            b.output.color = b.texture(cube.native, ray).level(lod);
          } else if (mode === "bias") {
            b.output.color = sample.bias(lod);
          } else {
            b.output.color = sample.level(lod);
          }
        }
      }
      const material = b.build();
      if (automatic) material.side = "double";
      if (mode !== "class" && mode !== "boxDirection" && !vector)
        material.setTexture("sky", cube.native);
      if (mode === "uniform") material.setTexture("second", cube.native);
      const mesh = new Mesh(geometry, material);
      mesh.scale.set(1.1, 0.9, 0.8);
      scene.add(mesh);
      try {
        const directions = boxed
          ? [
              [1, 0, 0],
              [0, -1, 0],
              [0, 0, -1],
              [-0.7, 0.37, 0.55],
              [0.23, -0.65, 0.84],
            ]
          : automatic
            ? [[0, 0, 1]]
            : [
                [1, 0.19, -0.37],
                [-1, 0.23, 0.33],
                [0.29, 1, -0.41],
                [0.33, -1, 0.21],
                [0.31, -0.25, 1],
                [-0.23, 0.31, -1],
              ];
        for (const [di, d] of directions.entries()) {
          if (!automatic) material.setUniform("direction", d);
          for (const variant of automatic
            ? [0, 1, 2, 3]
            : mode === "uniform" || mode === "clone"
              ? [0, 1]
              : mode === "bias"
                ? [0, 6]
                : [0, 2]) {
            if (boxed) {
              const center = variant
                ? [0.45, -0.31, 0.27]
                : [0.13, 0.17, -0.21];
              material.setUniform("center", center);
              mesh.position.set(variant ? 0.22 : 0, 0, variant ? -0.27 : 0);
              ortho.position.set(variant ? -0.26 : 0, variant ? 0.27 : 0, 2);
            }
            if (mode === "uniform" || mode === "clone")
              material.setTexture(
                mode === "uniform" ? "second" : "sky",
                (variant ? other : cube).native,
              );
            if (leveled) material.setUniform("lod", variant);
            if (automatic) {
              mesh.rotation.set(0, variant > 1 ? 1 : 0, 0, variant > 1 ? 0 : 1);
            }
            resolveWorldTransforms(scene);
            renderer.render(
              scene,
              [
                createFullscreenViewport(
                  automatic && variant % 2 ? cam : ortho,
                ),
              ],
              undefined,
              target,
            );
            const a = new Uint8Array(await renderer.readPixels(target));
            const e = r187("row");
            let max = 0;
            for (let i = 0; i < a.length; i++)
              max = Math.max(max, Math.abs(a[i] - e[i]));
            rows.push({
              mode,
              direction: di,
              variant,
              max,
              center: Array.from(a.slice(16, 20)),
            });
          }
        }
      } finally {
        ortho.position.set(0, 0, 2);
        scene.remove(mesh);
        material.dispose();
      }
    }
    return rows;
  } finally {
    for (const c of [cube, other]) {
      c.native.dispose();
    }
    geometry.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.cubeAccessors = "ready";
