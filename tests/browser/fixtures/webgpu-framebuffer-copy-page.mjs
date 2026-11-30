import * as T from "three/webgpu";
import { uv, vec4 } from "three/tsl";
import { Rectangle2 } from "@fourjs/math";
import { Texture, RenderTarget } from "@fourjs/render";
import {
  WebgpuRenderer,
  WebgpuColorAttachmentPass,
  copyWebgpuFramebufferToTexture,
  copyWebgpuTextureRegion,
  readWebgpuTextureSlice,
} from "@fourjs/render-webgpu";

window.probeGpuFramebufferCopy = async () => {
  const n = new WebgpuRenderer(),
    r = new T.WebGPURenderer();
  await n.initialize({ canvas: document.createElement("canvas") });
  await r.init();
  if (!r.backend.isWebGPUBackend)
    throw Error("Reference requires native WebGPU.");
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  cam.position.z = 1;
  const mat = new T.MeshBasicNodeMaterial(),
    geometry = new T.PlaneGeometry(2, 2);
  mat.fragmentNode = vec4(uv(), 0.25, 1);
  scene.add(new T.Mesh(geometry, mat));
  const values = [];
  for (const [samples, hdr] of [
    [1, false],
    [4, false],
    [4, true],
  ]) {
    const format = hdr ? "rgba16float" : "rgba8unorm",
      blue = hdr ? 2.5 : 0.25;
    mat.fragmentNode = vec4(uv(), blue, 1);
    mat.needsUpdate = true;
    const target = new RenderTarget({
        format: hdr ? "rgba16float" : "rgba8",
        width: 8,
        height: 8,
        depth: false,
        samples,
      }),
      other = new RenderTarget({ width: 8, height: 8, depth: false, samples });
    const dest = new Texture({
      width: 8,
      height: 8,
      format,
      role: "data",
      mipmaps: true,
      minFilter: "nearest-mipmap-nearest",
      ...(hdr ? {} : { data: new Uint8Array(256).fill(17) }),
    });
    const staging = new Texture({
      width: 4,
      height: 4,
      depth: 1,
      dimension: "array",
      format,
      role: "data",
    });
    const refTarget = new T.RenderTarget(8, 8, {
      type: hdr ? T.HalfFloatType : T.UnsignedByteType,
      samples: samples === 1 ? 0 : samples,
    });
    const refTexture = new T.FramebufferTexture(3, 2);
    refTexture.type = refTarget.texture.type;
    const pass = new WebgpuColorAttachmentPass({
      glsl: "",
      wgsl: `struct O { @location(0) a:vec4f, @location(1) b:vec4f };
@fragment fn fs(@location(0) uv:vec2f)->O{return O(vec4f(uv,${blue},1),vec4f(0));}`,
    });
    try {
      pass.render(n, [target, other]);
      copyWebgpuFramebufferToTexture(n, target, dest, {
        mipLevel: 1,
        region: new Rectangle2(2, 1, 3, 2),
      });
      copyWebgpuTextureRegion(n, dest, staging, { sourceMip: 1 });
      const actual = new (hdr ? Float32Array : Uint8Array)(
        await readWebgpuTextureSlice(n, { texture: staging, layer: 0 }),
      );
      r.setRenderTarget(refTarget);
      r.render(scene, cam);
      // r187's WebGPU copy rectangle has its origin in the physical top row.
      r.copyFramebufferToTexture(refTexture, new T.Vector4(2, 8 - 1 - 2, 3, 2));
      const packed = await r.backend.copyTextureToBuffer(
        refTexture,
        0,
        0,
        3,
        2,
        0,
      );
      const expected = hdr
        ? Float32Array.from(packed, T.DataUtils.fromHalfFloat)
        : packed;
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++)
          for (let k = 0; k < 4; k++) {
            const ref =
              x < 3 && y < 2
                ? expected[((1 - y) * 3 + x) * 4 + k]
                : hdr
                  ? 0
                  : 17;
            if (actual[(y * 4 + x) * 4 + k] !== ref)
              throw Error(
                "Mismatch " +
                  [samples, x, y, k, actual[(y * 4 + x) * 4 + k], ref],
              );
          }
      values.push([...actual.slice(0, 4)]);
    } finally {
      r.setRenderTarget(null);
      refTarget.dispose();
      refTexture.dispose();
      target.dispose();
      other.dispose();
      dest.dispose();
      staging.dispose();
      pass.dispose();
    }
  }
  mat.dispose();
  geometry.dispose();
  n.dispose();
  r.dispose();
  return values;
};
document.body.dataset.gpuFramebufferCopy = "ready";

import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import { step, float } from "three/tsl";
window.probeGpuCanvasCopy = async () => {
  const n = new WebgpuRenderer(),
    r = new T.WebGPURenderer({ outputBufferType: T.UnsignedByteType });
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  await n.initialize({ canvas, canvasCapture: true });
  await r.init();
  if (!r.backend.isWebGPUBackend)
    throw Error("Reference requires native WebGPU.");
  const ns = new Scene(),
    nc = new OrthographicCamera(),
    rs = new T.Scene(),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 1;
  const mat = new T.MeshBasicNodeMaterial(),
    g = new T.PlaneGeometry(2, 2);
  const right = step(0.5, uv().x),
    top = step(0.5, uv().y);
  mat.fragmentNode = vec4(right, top, float(1).sub(right), 1);
  rs.add(new T.Mesh(g, mat));
  const dest = new Texture({
      width: 8,
      height: 8,
      mipmaps: true,
      role: "data",
    }),
    ret = [];
  const staging = new Texture({
    width: 4,
    height: 4,
    depth: 1,
    dimension: "array",
    role: "data",
  });
  try {
    for (const size of [8, 12]) {
      n.resize(size, size);
      r.setSize(size, size, false);
      const half = size / 2;
      const views = [];
      for (let iy = 0; iy < 2; iy++)
        for (let ix = 0; ix < 2; ix++)
          views.push({
            ...createFullscreenViewport(nc),
            normalized: false,
            x: ix * half,
            y: iy * half,
            width: half,
            height: half,
            clearColor: [ix, iy, 1 - ix, 1],
          });
      n.render(ns, views);
      copyWebgpuFramebufferToTexture(n, null, dest, {
        mipLevel: 1,
        region: new Rectangle2(half - 1, half - 1, 3, 2),
      });
      copyWebgpuTextureRegion(n, dest, staging, { sourceMip: 1 });
      const actual = new Uint8Array(
        await readWebgpuTextureSlice(n, { texture: staging, layer: 0 }),
      );
      r.render(rs, rc);
      const ref = new T.FramebufferTexture(3, 2);
      r.copyFramebufferToTexture(
        ref,
        new T.Vector4(half - 1, size - (half - 1) - 2, 3, 2),
      );
      const expected = await r.backend.copyTextureToBuffer(ref, 0, 0, 3, 2, 0);
      ref.dispose();
      for (let y = 0; y < 2; y++)
        for (let x = 0; x < 3; x++)
          for (let k = 0; k < 4; k++) {
            const a = actual[(y * 4 + x) * 4 + k],
              b = expected[((1 - y) * 3 + x) * 4 + k];
            if (a !== b)
              throw Error("Canvas copy mismatch " + [size, x, y, k, a, b]);
          }
      ret.push([...actual.slice(0, 12), ...actual.slice(16, 28)]);
    }
  } finally {
    g.dispose();
    mat.dispose();
    dest.dispose();
    staging.dispose();
    n.dispose();
    r.dispose();
  }
  return ret;
};
