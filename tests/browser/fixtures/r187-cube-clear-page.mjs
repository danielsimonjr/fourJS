import { observe } from "./observe-renderer.mjs";
import {
  WebGLRenderer,
  WebGLCubeRenderTarget,
  DataTexture,
  Color,
  LinearSRGBColorSpace,
  EquirectangularReflectionMapping,
} from "three";
import {
  PMREMGenerator,
  WebGPURenderer,
  CubeRenderTarget as CommonTarget,
} from "three/webgpu";
import {
  createPrefilteredEnvironment,
  decodeFloat16,
  float16Words,
  CubeRenderTarget,
} from "@fourjs/render";
import { equirectangularToCube } from "@fourjs/assets";

const runProbe = async () => {
  const size = 8;
  const native = new CubeRenderTarget(size);
  const gl = new WebGLRenderer(),
    wg = new WebGPURenderer();
  const classic = new WebGLCubeRenderTarget(size),
    common = new CommonTarget(size);
  const panorama = new DataTexture(new Uint8Array(32 * 16 * 4), 32, 16);
  panorama.mapping = EquirectangularReflectionMapping;
  for (let row = 0; row < 16; row++)
    for (let col = 0; col < 32; col++)
      panorama.image.data.set(
        row < 4
          ? [0, 0, 255, 255]
          : row >= 12
            ? [255, 0, 0, 255]
            : [0, 255, 0, 255],
        4 * (row * 32 + col),
      );
  panorama.needsUpdate = true;
  const samples = [];
  const read = async (face) => {
    const pixels = new Uint8Array(size * size * 4);
    gl.readRenderTargetPixels(classic, 0, 0, size, size, pixels, face);
    const other = await wg.readRenderTargetPixelsAsync(
      common,
      0,
      0,
      size,
      size,
      0,
      face,
    );
    return [pixels, other];
  };
  try {
    await wg.init();
    gl.outputColorSpace = wg.outputColorSpace = LinearSRGBColorSpace;
    const source = equirectangularToCube(
      {
        width: 32,
        height: 16,
        data: Float32Array.from(panorama.image.data, (v) => v / 255),
      },
      { faceSize: size, filter: "nearest" },
    );
    classic.fromEquirectangularTexture(gl, panorama);
    common.fromEquirectangularTexture(wg, panorama);
    // Sample the centre of each face, away from the two latitude boundaries.
    const i = 4 * (size * 4 + 4);
    for (let face = 0; face < 6; face++) {
      const offset = face * size * size * 4 + i;
      const rgba = Array.from(
        source.data.slice(offset, offset + 4),
        (v) => v * 255,
      );
      for (const pixels of await read(face)) {
        if (pixels.slice(i, i + 4).join() !== rgba.join())
          throw Error(
            "panorama face " +
              face +
              " " +
              pixels.slice(i, i + 4) +
              " expected " +
              rgba,
          );
      }
      samples.push(rgba);
    }
    const rgba = [0.2, 0.4, 0.8, 1];
    gl.setClearColor(new Color(...rgba), 1);
    wg.setClearColor(new Color(...rgba), 1);
    classic.clear(gl, true, false, false);
    common.clear(wg, true, false, false);
    native.clearColor(rgba);
    for (let face = 0; face < 6; face++) {
      const offset = face * size * size * 4;
      for (const pixels of await read(face)) {
        if (
          pixels.length !== size * size * 4 ||
          !pixels.every((v, i) => v === native.texture.data[offset + i])
        )
          throw Error("clear face " + face + " " + pixels.slice(0, 4));
      }
    }
    samples.push([...native.texture.data.slice(0, 4)]);
    return samples;
  } finally {
    native.dispose();
    classic.dispose();
    common.dispose();
    panorama.dispose();
    gl.dispose();
    await wg.dispose();
  }
};
window.cubeClearProbe = () =>
  observe(
    {
      WGSLNodeBuilder:
        "generateTextureDimension generateTextureLod generateWrapFunction",
    },
    () => runProbe(),
  );
// Different radiances prevent a stale generator cache from passing the
// asynchronous or target-reuse cases. Constant environments are invariant
// under GGX filtering at any face size, including r187's 256-texel floor.
window.pmremInputsProbe = async () => {
  const renderer = new WebGPURenderer();
  const generator = new PMREMGenerator(renderer);
  const input = new CommonTarget(8);
  const cube = new CubeRenderTarget(8);
  let previous = null,
    refTarget = null;
  const rows = [];
  try {
    await renderer.init();
    renderer.outputColorSpace = LinearSRGBColorSpace;
    await generator.compileCubemapShader();
    await generator.compileEquirectangularShader();
    for (let i = 0; i < 4; i++) {
      const rgba = [(i + 1) * 40, 60, 180, 255];
      const linear = rgba.map((n) => n / 255);
      const data = Uint8Array.from(
        { length: 16 * 8 * 4 },
        (_, index) => rgba[index % 4],
      );
      const texture = new DataTexture(data, 16, 8);
      texture.mapping = EquirectangularReflectionMapping;
      texture.needsUpdate = true;
      try {
        let source, result;
        if (i < 2) {
          source = equirectangularToCube(
            {
              width: 16,
              height: 8,
              data: Float32Array.from(data, (v) => v / 255),
            },
            { faceSize: 8 },
          );
          result =
            i === 0
              ? generator.fromEquirectangular(texture)
              : await generator.fromEquirectangularAsync(texture, refTarget);
        } else {
          cube.clearColor(linear);
          source = cube.texture;
          renderer.setClearColor(new Color(...linear), 1);
          input.clear(renderer);
          result =
            i === 2
              ? generator.fromCubemap(input.texture, refTarget)
              : await generator.fromCubemapAsync(input.texture, refTarget);
        }
        if (refTarget && result !== refTarget)
          throw Error("reference PMREM target changed");
        refTarget = result;
        const native = createPrefilteredEnvironment(source, {
          faceSize: 8,
          samples: 16,
          target: previous ?? undefined,
        });
        if (previous && native !== previous)
          throw Error("native PMREM target changed");
        previous = native;
        const expected = await renderer.readRenderTargetPixelsAsync(
          result,
          0,
          0,
          1,
          1,
          0,
          i,
        );
        const pixel = Array.from(
          float16Words(native.data).slice(0, 4),
          decodeFloat16,
        );
        for (let k = 0; k < 4; k++) {
          const value = decodeFloat16(expected[k]);
          if (!Number.isFinite(value) || Math.abs(pixel[k] - value) > 0.002)
            throw Error(
              "PMREM input " +
                i +
                " channel " +
                k +
                " native " +
                pixel[k] +
                " reference " +
                value,
            );
        }
        rows.push(pixel.map((n) => Math.round(n * 255)));
      } finally {
        texture.dispose();
      }
    }
    return rows;
  } finally {
    previous?.dispose();
    refTarget?.dispose();
    cube.dispose();
    input.dispose();
    generator.dispose();
    await renderer.dispose();
  }
};
document.body.dataset.cubeClearProbe = "ready";
