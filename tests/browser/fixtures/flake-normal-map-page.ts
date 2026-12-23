import { createFlakeNormalMap } from "@fourjs/render";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/flake-normal-map-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** FNV-1a over every RGBA byte of one row. The recorded pixels would need 400 KB. */
function checksum(bytes: ArrayLike<number>): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++)
    hash = Math.imul(hash ^ bytes[i], 0x01000193);
  return hash >>> 0;
}

/** Counts the rows with a different RGB or alpha byte after matching image origins. */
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
  try {
    texture = defaults
      ? createFlakeNormalMap(surface)
      : createFlakeNormalMap(surface, rng());
    const reference = recorded<number[]>(`${width}x${height}`);
    const pixels = texture.data!;
    let differences = 0;
    for (let y = 0; y < height; y++) {
      const row = (height - 1 - y) * width * 4;
      if (checksum(pixels.subarray(row, row + width * 4)) !== reference[y])
        differences++;
    }
    return [differences, new Set(pixels).size];
  } finally {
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
