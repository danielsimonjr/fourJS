import { createMulberry32 } from "@fourjs/math";
import { createFlakeNormalMap } from "@fourjs/render";
import { FlakesTexture } from "three/addons/textures/FlakesTexture.js";

/** Compares every generated RGB and alpha byte after matching image origins. */
function compareFlakes(defaults: boolean) {
  const width = defaults ? 512 : 128,
    height = defaults ? 512 : 55;
  const rng = () => {
    let state = 1234;
    return () =>
      (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  };
  const surface = document.createElement("canvas");
  surface.width = width;
  surface.height = height;
  let texture: ReturnType<typeof createFlakeNormalMap> | undefined;
  const saved = Math.random;
  try {
    texture = defaults
      ? createFlakeNormalMap(surface)
      : createFlakeNormalMap(surface, rng());
    const referenceRandom = createMulberry32();
    Math.random = defaults ? () => referenceRandom.nextFloat01() : rng();
    const reference = defaults
      ? new FlakesTexture()
      : new FlakesTexture(width, height);
    const data = reference
      .getContext("2d")!
      .getImageData(0, 0, width, height).data;
    const pixels = texture.data!;
    let differences = 0;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width * 4; x++)
        if (
          pixels[(height - 1 - y) * width * 4 + x] !== data[y * width * 4 + x]
        )
          differences++;
    return [differences, new Set(pixels).size];
  } finally {
    Math.random = saved;
    texture?.dispose();
  }
}
declare global {
  interface Window {
    compareFlakes: typeof compareFlakes;
  }
}
window.compareFlakes = compareFlakes;
document.body.dataset.flakes = "ready";
