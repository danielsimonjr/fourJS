import { createMulberry32 } from "@fourjs/math";
import { ImageBitmapTexture, type ImageReadSurface } from "./host-texture.js";

/** Fresh host 2D surface for drawing the procedural normal field. */
export interface FlakeSurface extends ImageReadSurface {
  getContext(kind: "2d"):
    | (NonNullable<ReturnType<ImageReadSurface["getContext"]>> & {
        fillStyle: unknown;
        fillRect(x: number, y: number, width: number, height: number): void;
        beginPath(): void;
        arc(
          x: number,
          y: number,
          radius: number,
          start: number,
          end: number,
        ): void;
        fill(): void;
      })
    | null;
}

function defaultFlakeRandom(): () => number {
  const stream = createMulberry32();
  return () => stream.nextFloat01();
}

/** Draws 4,000 oriented flakes into a fresh host canvas and returns a linear normal map. Defaults to a fresh deterministic Mulberry32 stream. Supply a source returning values in [0, 1) for repeatable output. */
export function createFlakeNormalMap(
  surface: FlakeSurface,
  random = defaultFlakeRandom(),
): ImageBitmapTexture {
  const ctx = surface.getContext("2d");
  if (!ctx)
    throw new Error("A readable 2D canvas is required for a flake normal map.");
  const { width, height } = surface;
  ctx.fillStyle = "rgb(127,127,255)";
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 4000; i++) {
    const x = random() * width,
      y = random() * height,
      radius = 3 + 3 * random();
    const nx = 2 * random() - 1,
      ny = 2 * random() - 1,
      nz = 1.5;
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
    ctx.fillStyle = `rgb(${(nx / length) * 127 + 127},${(ny / length) * 127 + 127},${(nz / length) * 255})`;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    ctx.fill();
  }
  return new ImageBitmapTexture(surface, {
    surface,
    role: "data",
    colorSpace: "linear",
  });
}
