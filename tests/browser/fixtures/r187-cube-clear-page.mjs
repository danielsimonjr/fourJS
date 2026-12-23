import {
  createPrefilteredEnvironment,
  decodeFloat16,
  float16Words,
  CubeRenderTarget,
} from "@fourjs/render";
import { equirectangularToCube } from "@fourjs/assets";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/r187-cube-clear-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.cubeClearProbe = async () => {
  const r187 = recorded.inOrder("clears");
  const size = 8;
  const native = new CubeRenderTarget(size);
  const pixels = new Uint8Array(32 * 16 * 4);
  for (let row = 0; row < 16; row++)
    for (let col = 0; col < 32; col++)
      pixels.set(
        row < 4
          ? [0, 0, 255, 255]
          : row >= 12
            ? [255, 0, 0, 255]
            : [0, 255, 0, 255],
        4 * (row * 32 + col),
      );
  const samples = [];
  try {
    const source = equirectangularToCube(
      {
        width: 32,
        height: 16,
        data: Float32Array.from(pixels, (v) => v / 255),
      },
      { faceSize: size, filter: "nearest" },
    );
    // Sample the centre of each face, away from the two latitude boundaries.
    const i = 4 * (size * 4 + 4);
    for (let face = 0; face < 6; face++) {
      const offset = face * size * size * 4 + i;
      const rgba = Array.from(
        source.data.slice(offset, offset + 4),
        (v) => v * 255,
      );
      // Both r187 renderers, WebGL first.
      for (const pixels of r187("faces")) {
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
    native.clearColor(rgba);
    for (let face = 0; face < 6; face++) {
      const offset = face * size * size * 4;
      for (const pixels of r187("faces")) {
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
  }
};
// Different radiances prevent a stale generator cache from passing the
// asynchronous or target-reuse cases. Constant environments are invariant
// under GGX filtering at any face size, including r187's 256-texel floor.
window.pmremInputsProbe = async () => {
  const r187 = recorded.inOrder("PMREM");
  const cube = new CubeRenderTarget(8);
  let previous = null;
  const rows = [];
  try {
    for (let i = 0; i < 4; i++) {
      const rgba = [(i + 1) * 40, 60, 180, 255];
      const linear = rgba.map((n) => n / 255);
      const data = Uint8Array.from(
        { length: 16 * 8 * 4 },
        (_, index) => rgba[index % 4],
      );
      let source;
      if (i < 2) {
        source = equirectangularToCube(
          {
            width: 16,
            height: 8,
            data: Float32Array.from(data, (v) => v / 255),
          },
          { faceSize: 8 },
        );
      } else {
        cube.clearColor(linear);
        source = cube.texture;
      }
      const native = createPrefilteredEnvironment(source, {
        faceSize: 8,
        samples: 16,
        target: previous ?? undefined,
      });
      if (previous && native !== previous)
        throw Error("native PMREM target changed");
      previous = native;
      const expected = r187("half floats");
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
    }
    return rows;
  } finally {
    previous?.dispose();
    cube.dispose();
  }
};
document.body.dataset.cubeClearProbe = "ready";
