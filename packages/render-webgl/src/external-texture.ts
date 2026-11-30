import { ExternalTexture } from "@fourjs/render";
import { GL } from "./gl-program.js";

/** Borrow a complete 2D color texture. The caller configures its filtering, wrapping and storage. */
export function importWebglTexture(
  context: { isTexture(texture: object): boolean },
  texture: object,
  width: number,
  height: number,
): ExternalTexture {
  if (!context.isTexture(texture))
    throw new TypeError("Expected a live texture from this WebGL context.");
  return new ExternalTexture(width, height, context, {
    texture,
    version: 0,
    target: GL.TEXTURE_2D,
  });
}
