import * as T from "three/webgpu";
import {
  texture,
  textureBicubic,
  textureBicubicLevel,
  uv,
  vec2,
  uniform,
} from "three/tsl";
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
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({ forceWebGL: !gpu });
  await ref.init();
  const count = 64,
    width = 16,
    height = 8;
  const target = new RenderTarget({ width: count, height: 1 }),
    rt = new T.RenderTarget(count, 1);
  const scene = new Scene(),
    rs = new T.Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  const rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 2;
  const geometry = planeGeometry({ width: 2, height: 2 }),
    rg = new T.PlaneGeometry(2, 2);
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
      const rm = new T.DataTexture(data, width, height);
      rm.magFilter = T.LinearFilter;
      rm.minFilter = T.LinearMipmapLinearFilter;
      rm.generateMipmaps = true;
      rm.wrapS = rm.wrapT = repeat ? T.RepeatWrapping : T.ClampToEdgeWrapping;
      rm.needsUpdate = true;
      const ordinary = new Map();
      try {
        for (const mode of ["linear", "level", "strength"]) {
          const b = new NodeMaterialBuilder(),
            rmat = new T.MeshBasicNodeMaterial();
          // Probe across texture seams, at subtexel offsets on both axes.
          const u = b.uv().swizzle("x"),
            ru = uv().x;
          const p = b.vec2(
            u.multiply(1.75).subtract(0.33),
            u.multiply(2.375).subtract(0.58),
          );
          const rp = vec2(ru.mul(1.75).sub(0.33), ru.mul(2.375).sub(0.58));
          const level = b.uniform("lod", "float"),
            rl = uniform(0),
            tex = texture(rm, rp);
          b.output.color =
            mode === "strength"
              ? shaderTextureBicubic(b, "image", level, p)
              : mode === "level"
                ? shaderTextureBicubicLevel(b, "image", level, p)
                : b.sampler("image", p).level(level);
          rmat.fragmentNode =
            mode === "strength"
              ? textureBicubic(tex, rl)
              : mode === "level"
                ? textureBicubicLevel(tex, rl)
                : tex.level(rl);
          const material = b.build();
          const mesh = new Mesh(geometry, material),
            rmesh = new T.Mesh(rg, rmat);
          material.setTexture("image", map);
          scene.add(mesh);
          rs.add(rmesh);
          try {
            resolveWorldTransforms(scene);
            for (const lod of [0, 0.375, 1, 1.5, 2.625, 3, 4]) {
              const value = mode === "strength" ? lod / 4 : lod;
              material.setUniform("lod", value);
              rl.value = value;
              native.render(
                scene,
                [createFullscreenViewport(camera)],
                undefined,
                target,
              );
              ref.setRenderTarget(rt);
              ref.render(rs, rc);
              const a = new Uint8Array(await native.readPixels(target));
              const e = await ref.readRenderTargetPixelsAsync(
                rt,
                0,
                0,
                count,
                1,
              );
              if (mode === "linear") ordinary.set(lod, a);
              let max = 0,
                different = 0,
                range = 0;
              for (let x = 0; x < count; x++) {
                let changed = false;
                for (let c = 0; c < 4; c++) {
                  const j = x * 4 + c;
                  max = Math.max(max, Math.abs(a[j] - e[j]));
                  changed ||= Math.abs(a[j] - ordinary.get(lod)[j]) > 2;
                }
                different += Number(changed);
                range = Math.max(range, Math.abs(a[x * 4] - a[0]));
              }
              rows.push({ repeat, mode, lod, max, different, range });
            }
          } finally {
            scene.remove(mesh);
            rs.remove(rmesh);
            material.dispose();
            rmat.dispose();
          }
        }
      } finally {
        map.dispose();
        rm.dispose();
      }
    }
    return rows;
  } finally {
    target.dispose();
    rt.dispose();
    geometry.dispose();
    rg.dispose();
    native.dispose();
    ref.dispose();
  }
};
document.body.dataset.bicubic = "ready";
