import { createMulberry32 } from "@fourjs/math";
import { createFlakeNormalMap } from "@fourjs/render";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import {
  commandChecksum,
  observeCanvas,
  type CanvasCommand,
} from "./canvas-commands.js";
import recording from "./recorded/flake-normal-map-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/**
 * The drawing of r187 `FlakesTexture`, transcribed from
 * examples/jsm/textures/FlakesTexture.js, copyright 2010-2026 three.js authors,
 * MIT. The recorded checksum covers every canvas command of the original.
 */
function drawR187Flakes(
  context: CanvasRenderingContext2D,
  random: () => number,
) {
  const { width, height } = context.canvas;
  context.fillStyle = "rgb(127,127,255)";
  context.fillRect(0, 0, width, height);
  for (let i = 0; i < 4000; i++) {
    const x = random() * width;
    const y = random() * height;
    const r = random() * 3 + 3;
    let nx = random() * 2 - 1;
    let ny = random() * 2 - 1;
    let nz = 1.5;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    nx /= l;
    ny /= l;
    nz /= l;
    context.fillStyle = `rgb(${nx * 127 + 127},${ny * 127 + 127},${nz * 255})`;
    context.beginPath();
    context.arc(x, y, r, 0, Math.PI * 2);
    context.fill();
  }
}

/** Compares every generated RGB and alpha byte after matching image origins. */
function compareFlakes(defaults: boolean) {
  const width = defaults ? 512 : 128,
    height = defaults ? 512 : 55;
  const rng = () => {
    let state = 1234;
    return () =>
      (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  };
  const surface = document.createElement("canvas"),
    reference = document.createElement("canvas");
  surface.width = reference.width = width;
  surface.height = reference.height = height;
  let texture: ReturnType<typeof createFlakeNormalMap> | undefined;
  try {
    texture = defaults
      ? createFlakeNormalMap(surface)
      : createFlakeNormalMap(surface, rng());
    const context = reference.getContext("2d")!,
      commands: CanvasCommand[] = [],
      referenceRandom = createMulberry32();
    drawR187Flakes(
      observeCanvas(context, commands),
      defaults ? () => referenceRandom.nextFloat01() : rng(),
    );
    if (commandChecksum(commands) !== recorded<number>(`${width}x${height}`))
      throw new Error("The reference no longer draws the recorded r187 flakes");
    const { data } = context.getImageData(0, 0, width, height);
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
