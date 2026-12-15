import type { Renderer } from "./renderer.js";
import type { ShaderDrawContext } from "./shader-draw-hooks.js";
import { shaderFrame } from "./shader-frame.js";

/** Choose updates per object draw, render call or animation frame, or disable the callback. */
export type ShaderUpdateFrequency = "none" | "frame" | "render" | "object";

/** Times in seconds shared by scheduled callbacks on one renderer. */
export interface ShaderUpdateTiming {
  /** Animation-frame identity shared by renders within withShaderFrame or Application.step. */
  readonly frameId: number;
  /** Render-call identity, including separate calls within an animation frame. */
  readonly renderId: number;
  /** Monotonic time since this renderer's first observed shader-update frame. */
  readonly time: number;
  /** Time between this frame and the preceding observed frame. Zero on the first. */
  readonly deltaTime: number;
}

type DrawUpdate = (context: ShaderDrawContext) => void;
type Phase = "before" | "update" | "after";
type Completed = Partial<Record<Phase, WeakSet<object>>>;
interface Frame {
  id: number;
  time: number;
  deltaTime: number;
  completed: Completed;
}
interface Clock {
  start: number;
  last: number;
  scoped?: Frame;
}
interface Render {
  frame: Frame;
  timing: ShaderUpdateTiming;
  completed: Completed;
}
const clocks = new WeakMap<Renderer, Clock>();
const renders = new WeakMap<object, Render>();

function currentRender(draw: ShaderDrawContext): Render {
  const key = draw.renderScope;
  if (!key) throw new Error("Shader updates require an active renderer draw.");
  let render = renders.get(key);
  if (render) return render;
  const scoped = shaderFrame(draw.renderer);
  let clock = clocks.get(draw.renderer);
  let frame = clock?.scoped;
  if (!frame || scoped === undefined || frame.id !== scoped) {
    const now = performance.now() / 1000;
    if (!clock) {
      clock = { start: now, last: now };
      clocks.set(draw.renderer, clock);
    }
    frame = {
      id: scoped ?? draw.frameId,
      time: now - clock.start,
      deltaTime: now - clock.last,
      completed: {},
    };
    clock.last = now;
    if (scoped !== undefined) clock.scoped = frame;
  }
  const { id, time, deltaTime } = frame;
  render = {
    frame,
    timing: { frameId: id, renderId: draw.frameId, time, deltaTime },
    completed: {},
  };
  renders.set(key, render);
  return render;
}

/**
 * Wraps a beforeObject, object or afterObject hook with a shader update frequency.
 * Share a wrapper across materials for one update at the chosen boundary. Use
 * separate wrappers for independently scheduled phases. An optional reference
 * can instead share completion across wrappers (for example per material), with
 * independent before/update/after phases matching r187 NodeFrame. Returning false retries
 * on the next eligible draw. A thrown callback also releases the reservation.
 */
export function scheduleShaderUpdate(
  frequency: ShaderUpdateFrequency,
  update: (
    context: ShaderDrawContext,
    timing: ShaderUpdateTiming,
  ) => boolean | void,
  options?: {
    readonly reference: (context: ShaderDrawContext) => object;
    readonly phase?: Phase;
  },
): DrawUpdate {
  if (!["none", "frame", "render", "object"].includes(frequency))
    throw new RangeError("Unknown shader update frequency.");
  const phase = options?.phase ?? "update";
  if (phase !== "update" && phase !== "before" && phase !== "after")
    throw new RangeError("Unknown shader update phase.");
  const run: DrawUpdate = (draw) => {
    if (frequency === "none") return;
    const render = currentRender(draw);
    const scope =
      frequency === "frame"
        ? render.frame.completed
        : frequency === "render"
          ? render.completed
          : undefined;
    const key = options ? options.reference(draw) : run;
    const completed = scope ? (scope[phase] ??= new WeakSet()) : undefined;
    if (completed?.has(key)) return;
    completed?.add(key);
    let accepted = false;
    try {
      accepted = update(draw, render.timing) !== false;
    } finally {
      if (!accepted) completed?.delete(key);
    }
  };
  return run;
}
