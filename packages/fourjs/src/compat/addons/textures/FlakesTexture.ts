import { createFlakeNormalMap, type FlakeSurface } from "@fourjs/render";

interface Canvas2DContextLike {
  fillStyle: unknown;
  fillRect(x: number, y: number, width: number, height: number): void;
  clearRect(x: number, y: number, width: number, height: number): void;
  drawImage(image: object, x: number, y: number): void;
  beginPath(): void;
  arc(x: number, y: number, radius: number, start: number, end: number): void;
  fill(): void;
  getImageData(
    x: number,
    y: number,
    width: number,
    height: number,
  ): { data: Uint8ClampedArray; width: number; height: number };
}

interface HostDocument {
  createElement(
    tag: "canvas",
  ): FlakeSurface & { width: number; height: number };
}

function parseRgb(style: unknown): [number, number, number] {
  if (typeof style !== "string") return [127, 127, 255];
  const match = /rgb\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/.exec(
    style,
  );
  if (!match) return [127, 127, 255];
  return [
    Math.max(0, Math.min(255, Math.round(Number(match[1])))),
    Math.max(0, Math.min(255, Math.round(Number(match[2])))),
    Math.max(0, Math.min(255, Math.round(Number(match[3])))),
  ];
}

function createSoftwareSurface(width: number, height: number): FlakeSurface {
  const data = new Uint8ClampedArray(width * height * 4);
  let arcX = 0;
  let arcY = 0;
  let arcR = 0;
  let hasArc = false;
  const ctx: Canvas2DContextLike = {
    fillStyle: "rgb(127,127,255)",
    fillRect(x: number, y: number, w: number, h: number) {
      const [r, g, b] = parseRgb(this.fillStyle);
      const x0 = Math.max(0, Math.floor(x));
      const y0 = Math.max(0, Math.floor(y));
      const x1 = Math.min(width, Math.ceil(x + w));
      const y1 = Math.min(height, Math.ceil(y + h));
      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          const offset = (py * width + px) * 4;
          data[offset] = r;
          data[offset + 1] = g;
          data[offset + 2] = b;
          data[offset + 3] = 255;
        }
      }
    },
    clearRect(x: number, y: number, w: number, h: number) {
      const x0 = Math.max(0, Math.floor(x));
      const y0 = Math.max(0, Math.floor(y));
      const x1 = Math.min(width, Math.ceil(x + w));
      const y1 = Math.min(height, Math.ceil(y + h));
      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          const offset = (py * width + px) * 4;
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 0;
        }
      }
    },
    drawImage() {},
    beginPath() {
      hasArc = false;
    },
    arc(x: number, y: number, radius: number) {
      arcX = x;
      arcY = y;
      arcR = Math.max(0, radius);
      hasArc = true;
    },
    fill() {
      if (!hasArc) return;
      const [r, g, b] = parseRgb(this.fillStyle);
      const rSq = arcR * arcR;
      const x0 = Math.max(0, Math.floor(arcX - arcR));
      const y0 = Math.max(0, Math.floor(arcY - arcR));
      const x1 = Math.min(width - 1, Math.ceil(arcX + arcR));
      const y1 = Math.min(height - 1, Math.ceil(arcY + arcR));
      for (let py = y0; py <= y1; py++) {
        const dy = py + 0.5 - arcY;
        for (let px = x0; px <= x1; px++) {
          const dx = px + 0.5 - arcX;
          if (dx * dx + dy * dy <= rSq) {
            const offset = (py * width + px) * 4;
            data[offset] = r;
            data[offset + 1] = g;
            data[offset + 2] = b;
            data[offset + 3] = 255;
          }
        }
      }
    },
    getImageData(x: number, y: number, w: number, h: number) {
      const rw = Math.max(0, Math.min(width - x, w));
      const rh = Math.max(0, Math.min(height - y, h));
      const out = new Uint8ClampedArray(rw * rh * 4);
      for (let row = 0; row < rh; row++) {
        const srcStart = ((y + row) * width + x) * 4;
        out.set(data.subarray(srcStart, srcStart + rw * 4), row * rw * 4);
      }
      return { data: out, width: rw, height: rh };
    },
  };
  return {
    width,
    height,
    getContext(kind: "2d") {
      return kind === "2d" ? ctx : null;
    },
  };
}

/** Procedural metallic car-paint flake normal map backed by native {@link createFlakeNormalMap}. */
export class FlakesTexture {
  declare readonly width: number;
  declare readonly height: number;
  declare readonly getContext: FlakeSurface["getContext"];

  constructor(width = 512, height = 512) {
    if (
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width < 1 ||
      height < 1
    ) {
      throw new RangeError(
        "FlakesTexture requires positive integer dimensions.",
      );
    }
    let surface: FlakeSurface | null = null;
    const hostDoc = (globalThis as { document?: HostDocument }).document;
    if (hostDoc && typeof hostDoc.createElement === "function") {
      const canvas = hostDoc.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      if (canvas.getContext("2d")) {
        surface = canvas;
      }
    }
    surface ??= createSoftwareSurface(width, height);
    createFlakeNormalMap(surface);
    return surface as unknown as FlakesTexture;
  }
}
