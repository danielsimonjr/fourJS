import type { RhinoAsset, RhinoObject } from "@fourjs/assets";
import { Texture } from "@fourjs/render";
import { Vector3 } from "@fourjs/math";
import { Group, resolveWorldTransforms } from "@fourjs/scene";
import { instantiateRhino } from "../../../packages/fourjs/src/rhino.js";

export function inspectRhinoLabels(
  objects: RhinoObject[],
  definitions: [string, readonly RhinoObject[]][],
  layers: RhinoAsset["layers"],
) {
  const asset = {
    objects,
    definitions: new Map(definitions),
    layers,
    skipped: [],
  };
  const app = instantiateRhino(asset);
  try {
    resolveWorldTransforms(app.scene);
    const camera = new Group();
    camera.transform.rotation.setFromAxisAngle(
      new Vector3(0, 1, 0),
      Math.PI / 2,
    );
    const labels = app.textDots.map((sprite) => {
      const texture = sprite.material.texture as Texture;
      const data = texture.data!;
      // Convert native bottom-up rows back to canvas order for exact comparison.
      const pixels = [];
      for (let y = texture.height - 1; y >= 0; y--)
        pixels.push(
          ...data.subarray(y * texture.width * 4, (y + 1) * texture.width * 4),
        );
      return {
        name: sprite.name,
        size: [sprite.width, sprite.height],
        origin: Array.from(sprite.transform.worldMatrix.elements.slice(12, 15)),
        facing: Array.from(
          sprite
            .worldMatrixForView(camera, sprite.transform.worldMatrix)
            .elements.slice(8, 11),
        ),
        depthTest: sprite.material.depthTest,
        pixels,
      };
    });
    const textures = new Set(
      app.textDots.map((s) => s.material.texture as Texture),
    );
    const bytes = [...textures].reduce(
      (sum, t) => sum + t.width * t.height * 4,
      0,
    );
    instantiateRhino({ ...asset, textDotRasterBytes: bytes }).dispose();
    let rejected = false;
    try {
      instantiateRhino({ ...asset, textDotRasterBytes: bytes - 1 }).dispose();
    } catch (e) {
      rejected = String(e).includes("maximumDecodedBytes");
    }
    app.dispose();
    return {
      labels,
      unique: textures.size,
      rejected,
      disposed: [...textures].every((t) => t.disposed),
    };
  } finally {
    app.dispose();
  }
}

/**
 * Draws one text dot like the r187 3DMLoader of Three.js. Adapted from
 * examples/jsm/loaders/3DMLoader.js, copyright 2010-2026 three.js authors, MIT
 * License. Pixels depend on installed fonts, so tests draw them instead of
 * comparing with a recording.
 */
export function drawR187TextDot(dot: {
  text: string;
  fontHeight: number;
  fontFace: string;
  drawColor: { r: number; g: number; b: number; a: number };
}) {
  const ctx = document.createElement("canvas").getContext("2d")!;
  const font = `${dot.fontHeight}px ${dot.fontFace}`;
  ctx.font = font;
  const width = ctx.measureText(dot.text).width + 10;
  const height = dot.fontHeight + 10;
  const ratio = window.devicePixelRatio;
  ctx.canvas.width = width * ratio;
  ctx.canvas.height = height * ratio;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const { r, g, b, a } = dot.drawColor;
  ctx.fillStyle = `rgba(${r},${g},${b},${a})`;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "white";
  ctx.fillText(dot.text, width / 2, height / 2);
  const { data } = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  return {
    // Scale and depth test that the loader gives to its sprite.
    size: [width / 10, height / 10],
    depthTest: false,
    pixels: Array.from(data),
  };
}
Object.assign(globalThis, { inspectRhinoLabels, drawR187TextDot });
