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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/texture-region-copy-page.json" with { type: "json" };
window.textureRegionCopy = async function (gpu) {
  const r187 = recordedPage(recording).inOrder(gpu ? "webgpu" : "webgl");
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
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
    return n;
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
    copy(r, a, b, region);
    if (dimension === "2d") {
      // Copy between two ordinary 2D mips, then expose the written subresource
      // through an array slice for an independent native readback.
      const intermediate = make("2d", true);
      copy(r, a, intermediate, {
        sourceMip: 2,
        destinationMip: 1,
        sourceOrigin: [1, 0, 0],
        destinationOrigin: [2, 3, 0],
        extent: [1, 1, 1],
      });
      copy(r, intermediate, b, {
        sourceMip: 1,
        destinationMip: 2,
        sourceOrigin: [2, 3, 0],
        destinationOrigin: [1, 0, 2],
        extent: [1, 1, 1],
      });
      intermediate.dispose();
    }
    for (const mipLevel of [0, 1, 2])
      for (
        let layer = 0;
        layer < (dimension === "3d" ? 4 >> mipLevel : 4);
        layer++
      ) {
        const w = 8 >> mipLevel,
          actual = new Uint8Array(
            await read(r, { texture: b, layer, mipLevel }),
          );
        // A non-square read uses the origin of the chosen mip, not mip zero.
        const region = new Rectangle2(1, w > 2 ? 1 : 0, w - 1, Math.min(2, w));
        const sub = new Uint8Array(
          await read(r, { texture: b, layer, mipLevel }, region),
        );
        const { expected, expectedSub } = r187(
          `${dimension} mip ${mipLevel} layer ${layer}`,
        );
        if (sub.length !== expectedSub.length)
          throw Error("Wrong regional byte count");
        for (let i = 0; i < sub.length; i++)
          maxError = Math.max(maxError, Math.abs(sub[i] - expectedSub[i]));
        regionalBytes += sub.length;
        for (let i = 0; i < expected.length; i++) {
          maxError = Math.max(maxError, Math.abs(actual[i] - expected[i]));
          compared++;
          if (i % 4 === 0 && expected[i] !== 17) changed++;
        }
      }
    a.dispose();
    b.dispose();
  }
  // Read a region of one layer, as r187's public asynchronous readback did.
  const nativeArray = make("array", false);
  const region = new Rectangle2(2, 3, 3, 2);
  for (const layer of [1, 3]) {
    // r187 read them from a render target that was cleared texel by texel.
    const upstream = r187(`target layer ${layer}`);
    const actual = new Uint8Array(
      await read(r, { texture: nativeArray, layer }, region),
    );
    for (let i = 0; i < upstream.length; i++)
      maxError = Math.max(maxError, Math.abs(upstream[i] - actual[i]));
  }
  nativeArray.dispose();
  const destination = new RenderTarget({ width: 6, height: 5, depth: false });
  let targetBytes = 0;
  for (const [dimension, width, height] of [
    ["2d", 6, 5],
    ["array", 8, 6],
    ["3d", 5, 7],
  ]) {
    const a = make(dimension, false),
      z = dimension === "2d" ? 0 : 1;
    destination.resize(width, height);
    copy(r, a, destination, {
      sourceMip: 1,
      sourceOrigin: [1, 0, z],
      destinationOrigin: [1, 2, 0],
      extent: [3, 2, 1],
    });
    const expected = r187(`${dimension} to target`);
    const actual = new Uint8Array(await r.readPixels(destination));
    for (let i = 0; i < expected.length; i++)
      maxError = Math.max(maxError, Math.abs(expected[i] - actual[i]));
    if (actual[4 * (1 + 2 * width)] !== 28 || actual[3] !== 0)
      throw Error("Wrong fresh render target region or surrounding bytes.");
    targetBytes += actual.length;
    a.dispose();
  }
  destination.dispose();
  r.dispose();
  return { compared, changed, maxError, regionalBytes, targetBytes };
};
document.body.dataset.regionCopy = "ready";
