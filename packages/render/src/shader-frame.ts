import type { Renderer } from "./renderer.js";

// Scoped IDs are negative so they cannot collide with standalone render IDs.
const frames = new WeakMap<Renderer, number>();
let nextFrame = 0;
let countFrame: ((renderer: Renderer) => void) | undefined;

function trackFrameNumbers(): WeakMap<Renderer, number> {
  const counters = new WeakMap<Renderer, number>();
  countFrame = (renderer) =>
    counters.set(renderer, (counters.get(renderer) ?? 0) + 1);
  return counters;
}

// Applications that never read a shader frame ordinal need no per-render counter.
const frameNumbers = /* @__PURE__ */ trackFrameNumbers();

/** Current one-based animation frame on a renderer, or zero before its first frame. */
export function shaderFrameNumber(renderer: Renderer): number {
  return frameNumbers.get(renderer) ?? 0;
}

/** Advances a standalone draw when there is no enclosing application frame. @internal */
export function advanceShaderFrame(renderer: Renderer): void {
  if (countFrame && !frames.has(renderer)) countFrame(renderer);
}

/** Share one animation-frame identity across synchronous render calls on this renderer. */
export function withShaderFrame<T>(
  renderer: Renderer | null,
  draw: () => T,
): T {
  if (!renderer || frames.has(renderer)) return draw();
  countFrame?.(renderer);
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
