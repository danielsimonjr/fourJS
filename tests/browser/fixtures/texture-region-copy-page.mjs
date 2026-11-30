import { Rectangle2 } from "@fourjs/math";
import { Texture, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  copyWebglTextureRegion,
  readWebglTextureSlice,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  copyWebgpuTextureRegion,
  readWebgpuTextureSlice,
} from "@fourjs/render-webgpu";
import * as T from "three";
window.textureRegionCopy = async function (gpu) {
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  const t = new T.WebGLRenderer(),
    gl = t.getContext();
  const copy = gpu ? copyWebgpuTextureRegion : copyWebglTextureRegion,
    read = gpu ? readWebgpuTextureSlice : readWebglTextureSlice;
  const make = (dimension, blank) => {
    const depth = dimension === "2d" ? 1 : 4,
      width = 8,
      height = 8;
    const data = new Uint8Array(width * height * depth * 4);
    for (let z = 0; z < depth; z++)
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
          data.set(
            blank
              ? [17, 18, 19, 255]
              : [8 + 20 * (x >> 1), 16 + 20 * (y >> 1), 40 * z + 10, 255],
            4 * (x + width * (y + height * z)),
          );
    const n = new Texture({
      width,
      height,
      depth,
      dimension,
      data,
      role: "data",
      mipmaps: true,
      minFilter: "nearest-mipmap-nearest",
    });
    const ref =
      dimension === "2d"
        ? new T.DataTexture(data, width, height)
        : dimension === "array"
          ? new T.DataArrayTexture(data, width, height, depth)
          : new T.Data3DTexture(data, width, height, depth);
    ref.format = T.RGBAFormat;
    ref.generateMipmaps = true;
    ref.minFilter = T.NearestMipmapNearestFilter;
    ref.needsUpdate = true;
    t.initTexture(ref);
    return { n, ref };
  };
  let regionalBytes = 0;
  let compared = 0,
    changed = 0,
    maxError = 0;
  for (const dimension of ["2d", "array", "3d"]) {
    const a = make(dimension, false),
      dstDim = dimension === "2d" ? "array" : dimension,
      b = make(dstDim, true);
    const base = dimension === "2d" ? 0 : 1;
    const depth = dimension === "array" ? 2 : 1;
    const region = {
      sourceMip: 1,
      destinationMip: 1,
      sourceOrigin: [1, 0, base],
      destinationOrigin: [0, 1, 1],
      extent: [2, 2, depth],
    };
    copy(r, a.n, b.n, region);
    t.copyTextureToTexture(
      a.ref,
      b.ref,
      new T.Box3(new T.Vector3(1, 0, base), new T.Vector3(3, 2, base + depth)),
      new T.Vector3(0, 1, 1),
      1,
      1,
    );
    if (dimension === "2d") {
      // Copy between two ordinary 2D mips, then expose the written subresource
      // through an array slice for an independent native readback.
      const intermediate = make("2d", true);
      copy(r, a.n, intermediate.n, {
        sourceMip: 2,
        destinationMip: 1,
        sourceOrigin: [1, 0, 0],
        destinationOrigin: [2, 3, 0],
        extent: [1, 1, 1],
      });
      t.copyTextureToTexture(
        a.ref,
        intermediate.ref,
        new T.Box2(new T.Vector2(1, 0), new T.Vector2(2, 1)),
        new T.Vector2(2, 3),
        2,
        1,
      );
      copy(r, intermediate.n, b.n, {
        sourceMip: 1,
        destinationMip: 2,
        sourceOrigin: [2, 3, 0],
        destinationOrigin: [1, 0, 2],
        extent: [1, 1, 1],
      });
      t.copyTextureToTexture(
        intermediate.ref,
        b.ref,
        new T.Box2(new T.Vector2(2, 3), new T.Vector2(3, 4)),
        new T.Vector3(1, 0, 2),
        1,
        2,
      );
      intermediate.n.dispose();
      intermediate.ref.dispose();
    }
    for (const mipLevel of [0, 1, 2])
      for (
        let layer = 0;
        layer < (dimension === "3d" ? 4 >> mipLevel : 4);
        layer++
      ) {
        const w = 8 >> mipLevel,
          expected = new Uint8Array(w * w * 4),
          actual = new Uint8Array(
            await read(r, { texture: b.n, layer, mipLevel }),
          );
        const fb = gl.createFramebuffer();
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
        gl.framebufferTextureLayer(
          gl.READ_FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          t.properties.get(b.ref).__webglTexture,
          mipLevel,
          layer,
        );
        if (
          gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER) !==
          gl.FRAMEBUFFER_COMPLETE
        )
          throw Error("upstream slice readback failed");
        gl.readPixels(0, 0, w, w, gl.RGBA, gl.UNSIGNED_BYTE, expected);
        // A non-square read uses the origin of the chosen mip, not mip zero.
        const region = new Rectangle2(1, w > 2 ? 1 : 0, w - 1, Math.min(2, w));
        const sub = new Uint8Array(
          await read(r, { texture: b.n, layer, mipLevel }, region),
        );
        const expectedSub = new Uint8Array(region.width * region.height * 4);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
        gl.readPixels(
          region.x,
          region.y,
          region.width,
          region.height,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          expectedSub,
        );
        if (sub.length !== expectedSub.length)
          throw Error("Wrong regional byte count");
        for (let i = 0; i < sub.length; i++)
          maxError = Math.max(maxError, Math.abs(sub[i] - expectedSub[i]));
        regionalBytes += sub.length;
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
        gl.deleteFramebuffer(fb);
        for (let i = 0; i < expected.length; i++) {
          maxError = Math.max(maxError, Math.abs(actual[i] - expected[i]));
          compared++;
          if (i % 4 === 0 && expected[i] !== 17) changed++;
        }
      }
    a.n.dispose();
    b.n.dispose();
    a.ref.dispose();
    b.ref.dispose();
  }
  // Exercise the r187 public asynchronous readback on a selected target layer.
  const nativeArray = make("array", false);
  const referenceTarget = new T.WebGLArrayRenderTarget(8, 8, 4);
  const region = new Rectangle2(2, 3, 3, 2);
  for (const layer of [1, 3]) {
    t.setRenderTarget(referenceTarget, layer);
    t.setScissorTest(true);
    for (let y = region.y; y < region.y + region.height; y++)
      for (let x = region.x; x < region.x + region.width; x++) {
        t.setScissor(x, y, 1, 1);
        gl.clearBufferfv(
          gl.COLOR,
          0,
          Float32Array.of(
            (8 + 20 * (x >> 1)) / 255,
            (16 + 20 * (y >> 1)) / 255,
            (40 * layer + 10) / 255,
            1,
          ),
        );
      }
    t.setScissorTest(false);
    const upstream = await t.readRenderTargetPixelsAsync(
      referenceTarget,
      region.x,
      region.y,
      region.width,
      region.height,
      new Uint8Array(region.width * region.height * 4),
    );
    const actual = new Uint8Array(
      await read(r, { texture: nativeArray.n, layer }, region),
    );
    for (let i = 0; i < upstream.length; i++)
      maxError = Math.max(maxError, Math.abs(upstream[i] - actual[i]));
  }
  nativeArray.n.dispose();
  nativeArray.ref.dispose();
  t.setRenderTarget(null);
  referenceTarget.dispose();
  const destination = new RenderTarget({ width: 6, height: 5, depth: false });
  const upstreamTarget = new T.WebGLRenderTarget(6, 5, { depthBuffer: false });
  let targetBytes = 0;
  for (const [dimension, width, height] of [
    ["2d", 6, 5],
    ["array", 8, 6],
    ["3d", 5, 7],
  ]) {
    const a = make(dimension, false),
      z = dimension === "2d" ? 0 : 1;
    destination.resize(width, height);
    upstreamTarget.setSize(width, height);
    t.initRenderTarget(upstreamTarget);
    copy(r, a.n, destination, {
      sourceMip: 1,
      sourceOrigin: [1, 0, z],
      destinationOrigin: [1, 2, 0],
      extent: [3, 2, 1],
    });
    t.copyTextureToTexture(
      a.ref,
      upstreamTarget.texture,
      new T.Box3(new T.Vector3(1, 0, z), new T.Vector3(4, 2, z + 1)),
      new T.Vector3(1, 2, 0),
      1,
      0,
    );
    const expected = await t.readRenderTargetPixelsAsync(
      upstreamTarget,
      0,
      0,
      width,
      height,
      new Uint8Array(width * height * 4),
    );
    const actual = new Uint8Array(await r.readPixels(destination));
    for (let i = 0; i < expected.length; i++)
      maxError = Math.max(maxError, Math.abs(expected[i] - actual[i]));
    if (actual[4 * (1 + 2 * width)] !== 28 || actual[3] !== 0)
      throw Error("Wrong fresh render target region or surrounding bytes.");
    targetBytes += actual.length;
    a.n.dispose();
    a.ref.dispose();
  }
  destination.dispose();
  upstreamTarget.dispose();
  r.dispose();
  t.dispose();
  return { compared, changed, maxError, regionalBytes, targetBytes };
};
document.body.dataset.regionCopy = "ready";
