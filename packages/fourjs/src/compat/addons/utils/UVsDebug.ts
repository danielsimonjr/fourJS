import { uvLayoutSvg } from "@fourjs/geometry";
import type { BufferGeometry } from "../../geometry.js";

/** Canvas or headless surface returned by {@link UVsDebug}, carrying the native SVG UV layout. */
export interface UVsDebugCanvas {
  width: number;
  height: number;
  readonly svg: string;
}

interface HostCanvas {
  width: number;
  height: number;
  getContext(kind: "2d"): {
    fillStyle: string;
    strokeStyle: string;
    font: string;
    fillRect(x: number, y: number, width: number, height: number): void;
    beginPath(): void;
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    closePath(): void;
    stroke(): void;
    fillText(text: string, x: number, y: number): void;
  } | null;
}

interface HostDocument {
  createElement(tag: "canvas"): HostCanvas;
}

/** Draws a geometry's UV triangle layout onto a 2D canvas (with a native SVG layout string). */
export function UVsDebug(
  geometry: BufferGeometry,
  size = 1024,
): UVsDebugCanvas {
  const nativeGeometry = geometry.native;
  const svg = uvLayoutSvg(nativeGeometry, { size });

  const hostDoc = (globalThis as { document?: HostDocument }).document;
  if (hostDoc && typeof hostDoc.createElement === "function") {
    const canvas = hostDoc.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
      ctx.strokeStyle = "#3f3f3f";
      ctx.fillStyle = "#3f3f3f";
      ctx.font = "12px Arial, sans-serif";
      const uv = nativeGeometry.uvs;
      if (uv) {
        const indices = nativeGeometry.indices;
        const count = nativeGeometry.drawCount;
        for (let i = 0; i < count; i += 3) {
          const i0 = indices ? indices[i] : i;
          const i1 = indices ? indices[i + 1] : i + 1;
          const i2 = indices ? indices[i + 2] : i + 2;
          const x0 = uv[i0 * 2] * size;
          const y0 = (1 - uv[i0 * 2 + 1]) * size;
          const x1 = uv[i1 * 2] * size;
          const y1 = (1 - uv[i1 * 2 + 1]) * size;
          const x2 = uv[i2 * 2] * size;
          const y2 = (1 - uv[i2 * 2 + 1]) * size;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.closePath();
          ctx.stroke();
          ctx.fillText(String(i / 3), (x0 + x1 + x2) / 3, (y0 + y1 + y2) / 3);
        }
      }
    }
    return Object.assign(canvas, { svg });
  }

  return { width: size, height: size, svg };
}
