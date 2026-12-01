import type { Renderer } from "./renderer.js";

// Scoped IDs are negative so they cannot collide with standalone render IDs.
const frames = new WeakMap<Renderer, number>();
let nextFrame = 0;

/** Share one animation-frame identity across synchronous render calls on this renderer. */
export function withShaderFrame<T>(
  renderer: Renderer | null,
  draw: () => T,
): T {
  if (!renderer || frames.has(renderer)) return draw();
  frames.set(renderer, --nextFrame);
  try {
    return draw();
  } finally {
    frames.delete(renderer);
  }
}

/** Active application frame, if the renderer is inside one. */
export function shaderFrame(renderer: Renderer): number | undefined {
  return frames.get(renderer);
}
