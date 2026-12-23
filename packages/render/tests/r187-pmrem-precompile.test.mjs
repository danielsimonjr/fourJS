import { it, expect } from "vitest";
import { createPmremCube, createPrefilteredEnvironment } from "../src/index.js";

const SIZE = 8;

/** Six linear RGBA faces whose texels all differ. */
function faces(seed) {
  const data = new Float32Array(6 * SIZE * SIZE * 4);
  for (let i = 0; i < data.length; i++)
    data[i] = i % 4 === 3 ? 1 : ((i * 7 + seed * 13) % 64) / 64;
  return data;
}

// three r187 lets a caller warm up its two conversion shaders:
// compileCubemapShader and compileEquirectangularShader compile one material
// each, a repeated call compiles nothing, and later conversions draw all six
// faces with that material. The native filters run on the CPU and have no
// shader to warm up, so the first conversion must already equal later ones,
// also after another input was converted in between.
it.each([
  [
    "createPmremCube",
    (data) => createPmremCube(data, { size: SIZE }).levels,
    4,
  ],
  [
    "createPrefilteredEnvironment",
    (data) => {
      const texture = createPrefilteredEnvironment(
        { width: SIZE, height: SIZE, data },
        { faceSize: SIZE, samples: 8 },
      );
      const levels = [texture.data, ...texture.radianceMips];
      texture.dispose();
      return levels;
    },
    4,
  ],
])(
  "%s needs no warmup before its first conversion",
  (_name, convert, count) => {
    const input = faces(1),
      untouched = input.slice();
    const first = convert(input);
    expect(first).toHaveLength(count);
    const other = convert(faces(2));
    expect(other).not.toEqual(first);
    expect(convert(input)).toEqual(first);
    expect(input).toEqual(untouched);
  },
);
