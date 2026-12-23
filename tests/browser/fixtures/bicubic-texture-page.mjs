import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/bicubic-texture-page.json" with { type: "json" };
import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderTextureBicubic,
  shaderTextureBicubicLevel,
} from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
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

window.bicubicProbe = async (gpu) => {
  const r187 = recordedPage(recording).inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const count = 64,
    width = 16,
    height = 8;
  const target = new RenderTarget({ width: count, height: 1 });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const geometry = planeGeometry({ width: 2, height: 2 });
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      data.set(
        [
          x % 4 < 2 ? 208 : 16,
          y % 4 < 2 ? 192 : 32,
          ((x * 3 + y * 5) % 8) * 32,
          255,
        ],
        (x + y * width) * 4,
      );
    }
  const rows = [];
  try {
    for (const repeat of [false, true]) {
      const map = new Texture({
        width,
        height,
        data,
        mipmaps: true,
        filter: "linear",
        wrap: repeat ? "repeat" : "clamp-to-edge",
      });
      const changedData = data.map((v, i) => (i % 4 === 0 ? v + 32 : v));
      const changedMap = new Texture({ ...map.source, data: changedData });
      const ordinary = new Map();
      try {
        for (const mode of [
          "linear",
          "level",
          "strength",
          "constructor",
          "uniform",
        ]) {
          const b = new NodeMaterialBuilder();
          // Probe across texture seams, at subtexel offsets on both axes.
          const u = b.uv().swizzle("x");
          const p = b.vec2(
            u.multiply(1.75).subtract(0.33),
            u.multiply(2.375).subtract(0.58),
          );
          const level = b.uniform("lod", "float");
          if (mode === "strength") {
            b.output.color = shaderTextureBicubic(b, "image", level, p);
          } else if (mode === "level") {
            b.output.color = shaderTextureBicubicLevel(b, "image", level, p);
          } else {
            const sample = b.sampler("image", p).level(level);
            if (mode === "uniform") {
              const second = b.sampler("second", p).level(level);
              b.output.color = b.vec4(
                sample.swizzle("x"),
                second.swizzle("x"),
                second.swizzle("y"),
                1,
              );
            } else {
              b.output.color = sample;
            }
          }
          const material = b.build();
          const mesh = new Mesh(geometry, material);
          material.setTexture("image", map);
          scene.add(mesh);
          try {
            resolveWorldTransforms(scene);
            for (const lod of [0, 0.375, 1, 1.5, 2.625, 3, 4]) {
              const value = mode === "strength" ? lod / 4 : lod;
              const changedBinding = lod > 0 && lod < 3;
              if (mode === "uniform") {
                material.setTexture(
                  "second",
                  changedBinding ? changedMap : map,
                );
              }
              material.setUniform("lod", value);
              native.render(
                scene,
                [createFullscreenViewport(camera)],
                undefined,
                target,
              );
              const a = new Uint8Array(await native.readPixels(target));
              const e = r187(`${mode} ${lod}`);
              if (mode === "linear") ordinary.set(lod, a);
              let bindingError = 0;
              let max = 0,
                different = 0,
                range = 0;
              for (let x = 0; x < count; x++) {
                if (mode === "uniform")
                  bindingError = Math.max(
                    bindingError,
                    Math.abs(
                      a[x * 4 + 1] - a[x * 4] - (changedBinding ? 32 : 0),
                    ),
                  );
                let changed = false;
                for (let c = 0; c < 4; c++) {
                  const j = x * 4 + c;
                  max = Math.max(max, Math.abs(a[j] - e[j]));
                  changed ||= Math.abs(a[j] - ordinary.get(lod)[j]) > 2;
                }
                different += Number(changed);
                range = Math.max(range, Math.abs(a[x * 4] - a[0]));
              }
              rows.push({
                repeat,
                mode,
                lod,
                max,
                different,
                range,
                bindingError,
              });
            }
          } finally {
            scene.remove(mesh);
            material.dispose();
          }
        }
      } finally {
        map.dispose();
        changedMap.dispose();
      }
    }
    return rows;
  } finally {
    target.dispose();
    geometry.dispose();
    native.dispose();
  }
};
document.body.dataset.bicubic = "ready";
