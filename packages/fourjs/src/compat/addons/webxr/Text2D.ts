import { MeshBasicMaterial } from "../../basic.js";
import { PlaneGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import { CanvasTexture, DataTexture, RGBAFormat } from "../../texture.js";

interface HostCanvas {
  width: number;
  height: number;
  getContext(kind: "2d"): {
    font: string;
    fillStyle: string;
    textAlign: string;
    textBaseline: string;
    measureText(text: string): { width: number };
    fillRect(x: number, y: number, w: number, h: number): void;
    fillText(text: string, x: number, y: number): void;
  } | null;
}

interface HostDocument {
  createElement(tag: "canvas"): HostCanvas;
}

/** Creates a textured planar mesh displaying 2D text for WebXR UI panels. */
export function createText(message: string, height: number): Mesh {
  const fontSize = 100;
  let widthRatio = Math.max(1, message.length * 0.6);
  let texture: CanvasTexture | DataTexture;

  const hostDoc = (globalThis as { document?: HostDocument }).document;
  if (hostDoc && typeof hostDoc.createElement === "function") {
    const canvas = hostDoc.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.font = `normal ${fontSize}px Arial`;
      const textWidth = Math.max(1, Math.ceil(ctx.measureText(message).width));
      const textHeight = Math.ceil(fontSize * 1.2);
      canvas.width = textWidth;
      canvas.height = textHeight;
      ctx.font = `normal ${fontSize}px Arial`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(message, textWidth / 2, textHeight / 2);
      widthRatio = textWidth / textHeight;
      texture = new CanvasTexture(
        canvas as unknown as ConstructorParameters<typeof CanvasTexture>[0],
      );
    } else {
      texture = new DataTexture(
        new Uint8Array(4 * 4 * 4).fill(255),
        4,
        4,
        RGBAFormat,
      );
    }
  } else {
    texture = new DataTexture(
      new Uint8Array(4 * 4 * 4).fill(255),
      4,
      4,
      RGBAFormat,
    );
  }

  const geometry = new PlaneGeometry(height * widthRatio, height);
  const material = new MeshBasicMaterial({
    map: texture,
    transparent: true,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = message;
  return mesh;
}
