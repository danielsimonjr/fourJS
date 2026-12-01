import * as T from "three/webgpu";
import {
  texture,
  textureBicubic,
  textureBicubicLevel,
  textureLevel,
  uniformTexture,
  vec4,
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
      const changedData = data.map((v, i) => (i % 4 === 0 ? v + 32 : v));
      const changedMap = new Texture({ ...map.source, data: changedData });
      const changedReference = new T.DataTexture(changedData, width, height);
      for (const image of [rm, changedReference]) {
        image.magFilter = T.LinearFilter;
        image.minFilter = T.LinearMipmapLinearFilter;
        image.generateMipmaps = true;
        image.wrapS = image.wrapT = repeat
          ? T.RepeatWrapping
          : T.ClampToEdgeWrapping;
        image.needsUpdate = true;
      }
      const ordinary = new Map();
      try {
        for (const mode of [
          "linear",
          "level",
          "strength",
          "constructor",
          "uniform",
        ]) {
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
          let secondReference;
          if (mode === "strength") {
            b.output.color = shaderTextureBicubic(b, "image", level, p);
            rmat.fragmentNode = textureBicubic(tex, rl);
          } else if (mode === "level") {
            b.output.color = shaderTextureBicubicLevel(b, "image", level, p);
            rmat.fragmentNode = textureBicubicLevel(tex, rl);
          } else {
            const sample = b.sampler("image", p).level(level);
            if (mode === "uniform") {
              const second = b.sampler("second", p).level(level);
              const first = uniformTexture(rm);
              secondReference = uniformTexture(rm);
              const rFirst = first.sample(rp).level(rl),
                rSecond = secondReference.sample(rp).level(rl);
              b.output.color = b.vec4(
                sample.swizzle("x"),
                second.swizzle("x"),
                second.swizzle("y"),
                1,
              );
              rmat.fragmentNode = vec4(rFirst.r, rSecond.r, rSecond.g, 1);
            } else {
              b.output.color = sample;
              rmat.fragmentNode =
                mode === "constructor"
                  ? new T.TextureNode(rm, rp, rl)
                  : textureLevel(rm, rp, rl);
            }
          }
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
              const changedBinding = lod > 0 && lod < 3;
              if (secondReference) {
                material.setTexture(
                  "second",
                  changedBinding ? changedMap : map,
                );
                secondReference.value = changedBinding ? changedReference : rm;
              }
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
              let bindingError = 0;
              let max = 0,
                different = 0,
                range = 0;
              for (let x = 0; x < count; x++) {
                if (secondReference)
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
            rs.remove(rmesh);
            material.dispose();
            rmat.dispose();
          }
        }
      } finally {
        map.dispose();
        rm.dispose();
        changedMap.dispose();
        changedReference.dispose();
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
