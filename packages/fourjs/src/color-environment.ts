import type { ColorRGB } from "@fourjs/math";
import { createRadianceCube, type Texture } from "@fourjs/render";

/** Creates a uniform linear HDR environment. The caller owns the returned texture. */
export function createColorEnvironment(
  color: Readonly<ColorRGB> = [1, 1, 1],
): Texture {
  const data = new Float32Array(24);
  for (let face = 0; face < 6; face++) data.set([...color, 1], face * 4);
  return createRadianceCube({ width: 1, height: 1, data });
}
