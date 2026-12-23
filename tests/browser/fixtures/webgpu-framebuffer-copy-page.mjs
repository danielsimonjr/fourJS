import { Rectangle2 } from "@fourjs/math";
import { Texture, RenderTarget } from "@fourjs/render";
import {
  WebgpuRenderer,
  WebgpuColorAttachmentPass,
  copyWebgpuFramebufferToTexture,
  copyWebgpuTextureRegion,
  readWebgpuTextureSlice,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/webgpu-framebuffer-copy-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.probeGpuFramebufferCopy = async () => {
  const n = new WebgpuRenderer();
  await n.initialize({ canvas: document.createElement("canvas") });
  const values = [];
  for (const [samples, hdr] of [
    [1, false],
    [4, false],
    [4, true],
  ]) {
    const format = hdr ? "rgba16float" : "rgba8unorm",
      blue = hdr ? 2.5 : 0.25;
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
      const expected = recorded(`target copy, ${samples} samples, ${format}`);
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
      target.dispose();
      other.dispose();
      dest.dispose();
      staging.dispose();
      pass.dispose();
    }
  }
  n.dispose();
  return values;
};
document.body.dataset.gpuFramebufferCopy = "ready";

window.probeGpuCanvasCopy = async () => {
  const n = new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  await n.initialize({ canvas, canvasCapture: true });
  const ns = new Scene(),
    nc = new OrthographicCamera();
  const copies = recorded("canvas copies");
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
      const expected = copies[size];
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
    dest.dispose();
    staging.dispose();
    n.dispose();
  }
  return ret;
};
