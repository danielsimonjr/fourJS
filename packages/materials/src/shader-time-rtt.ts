import { ShaderGraphBuilder } from "./node-material-builder.js";
import type {
  ShaderExpression,
  ShaderOperand,
} from "./node-material-builder.js";
import type { ShaderGraph } from "./shader-graph.js";

/**
 * Uniform name a {@link shaderDeltaTime} graph reads: seconds elapsed on the
 * previous rendered frame, written by the host once per render call.
 */
export const SHADER_DELTA_TIME_UNIFORM = "shaderDeltaTime";

/**
 * Uniform name a {@link shaderFrameId} graph reads: the one-based ordinal of
 * the rendered frame, written by the host once per render call.
 */
export const SHADER_FRAME_ID_UNIFORM = "shaderFrameId";

/**
 * Sampler name a {@link shaderRTT} output graph reads: the caller binds the
 * rendered internal target's color texture under this name.
 */
export const SHADER_RTT_TEXTURE = "shaderRTT";

/**
 * r187 {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/utils/Timer.js | deltaTime}:
 * a uniform the render loop refreshes each frame with `frame.deltaTime` in
 * seconds. The graph half is the uniform; {@link ShaderFrameClock} supplies
 * the host-side value with r187 `NodeFrame.update` semantics.
 */
export function shaderDeltaTime(b: ShaderGraphBuilder): ShaderExpression {
  return b.uniform(SHADER_DELTA_TIME_UNIFORM, "float");
}

/**
 * r187 {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/utils/Timer.js | frameId}:
 * a uniform the render loop refreshes each frame with `frame.frameId`. r187
 * stores a `uint`; the fourJS uniform is a float because the §60 IR transports
 * uniforms as float types, and frame ordinals 1, 2, … are exact through an
 * `rgba16float` readback.
 */
export function shaderFrameId(b: ShaderGraphBuilder): ShaderExpression {
  return b.uniform(SHADER_FRAME_ID_UNIFORM, "float");
}

/**
 * Host-side clock with r187 `NodeFrame.update` semantics
 * ({@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/core/NodeFrame.js | NodeFrame.js}):
 * every `update` is one rendered frame — the frame ordinal starts at 1, and
 * the delta is the seconds between this update's first two monotonic clock
 * reads, so the first update already reports the elapsed frame time rather
 * than zero. Times are seconds (§7a); the clock reads `performance.now` by
 * default, which keeps it off simulation code paths (§10).
 *
 * Attach the values to a material once per render call with a `"frame"` draw
 * hook (`@fourjs/render`'s `setShaderDrawHooks`), which runs before the
 * material's uniforms upload:
 *
 * ```ts
 * const clock = new ShaderFrameClock();
 * setShaderDrawHooks(material, {
 *   frame: () => {
 *     clock.update();
 *     material.setUniform(SHADER_DELTA_TIME_UNIFORM, clock.deltaTime);
 *     material.setUniform(SHADER_FRAME_ID_UNIFORM, clock.frameId);
 *   },
 * });
 * ```
 */
export class ShaderFrameClock {
  readonly #now: () => number;
  #lastTime: number | undefined;
  #deltaTime = 0;
  #frameId = 0;
  #time = 0;

  /**
   * @param now monotonic milliseconds; defaults to `performance.now`. Tests
   * inject a scripted clock so expected values stay exact.
   */
  constructor(now: () => number = () => performance.now()) {
    this.#now = now;
  }

  /** Advances one rendered frame, exactly as r187 `NodeFrame.update` does. */
  update(): void {
    this.#frameId += 1;
    if (this.#lastTime === undefined) this.#lastTime = this.#now();
    this.#deltaTime = (this.#now() - this.#lastTime) / 1000;
    this.#lastTime = this.#now();
    this.#time += this.#deltaTime;
  }

  /** Seconds between this and the previous update; zero before the first. */
  get deltaTime(): number {
    return this.#deltaTime;
  }

  /** One-based ordinal of the most recent update. */
  get frameId(): number {
    return this.#frameId;
  }

  /** Seconds accumulated across updates. */
  get time(): number {
    return this.#time;
  }
}

/** The r187 `RTTNode` constructor's fourth argument, option by option. */
export interface ShaderRTTOptions {
  /** r187 `options.autoUpdate` — refresh the internal target every frame. Default `true`. */
  readonly autoUpdate?: boolean;
  /** r187 `options.resolutionScale` — factor the internal size scales by. Default `1`. */
  readonly resolutionScale?: number;
  /**
   * Internal texel the output graph samples, in `[0, 1]` UV. Default
   * `[0.5, 0.5]` — the center of a 1×1 target. Pick a texel center whenever
   * the size is not square so the sampled value does not depend on the
   * sampler's filter.
   */
  readonly sampleUV?: readonly [number, number];
}

/** A `kind: "graph"` §70 effect, shaped for `renderEffect` / `ShaderRenderTexture`. */
export interface ShaderRTTPass {
  readonly kind: "graph";
  readonly graph: ShaderGraph;
}

/**
 * The two screen graphs an r187
 * {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/utils/RTTNode.js | RTTNode}
 * comparison needs: one renders `node` into the internal target, the other
 * samples that target. `node` is authored on `b` — pass a dedicated builder so
 * the content graph stays independent of the output graph. The caller owns the
 * internal `RenderTarget`: create it at `{@link ShaderRTT.width} ×
 * {@link ShaderRTT.height}` in `rgba16float` (r187's `HalfFloatType` default),
 * render `content` into it (a `ShaderRenderTexture` carries `autoUpdate` and
 * `resolutionScale` for you), then draw `output` with the internal target's
 * color texture bound as `"shaderRTT"`.
 *
 * Sizes follow r187's constructor: `width ?? 1` and `height ?? 1` are the
 * constructed internal target's pixel dimensions; `resolutionScale` is carried
 * on {@link ShaderRTT.resolutionScale} and applied by r187 only in `setSize`
 * (auto-resize or `setResolutionScale`). Pass `rtt.width` and `rtt.height` as
 * `ShaderRenderTexture` `size` so the first draw matches the constructed target.
 */
export interface ShaderRTT {
  /** Renders `node`'s color into the internal target. */
  readonly content: ShaderRTTPass;
  /** Samples the internal target, bound as `"shaderRTT"`, at `sampleUV`. */
  readonly output: ShaderRTTPass;
  /** Constructed internal-target width — `width ?? 1`. */
  readonly width: number;
  /** Constructed internal-target height — `height ?? 1`. */
  readonly height: number;
  /** r187 `options.autoUpdate`, default `true`. */
  readonly autoUpdate: boolean;
  /** r187 `options.resolutionScale`, default `1`. */
  readonly resolutionScale: number;
}

/**
 * Builds the r187
 * {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/utils/RTTNode.js | RTTNode}
 * argument order — node, width, height, options — as a graph pair. See
 * {@link ShaderRTT} for the render wiring.
 */
export function shaderRTT(
  b: ShaderGraphBuilder,
  node: ShaderOperand,
  width: number | null = null,
  height: number | null = null,
  options: ShaderRTTOptions = {},
): ShaderRTT {
  if (
    (width !== null && (!Number.isSafeInteger(width) || width < 1)) ||
    (height !== null && (!Number.isSafeInteger(height) || height < 1))
  ) {
    throw new RangeError(
      "shaderRTT width and height must be positive integers or null.",
    );
  }
  if (
    options.resolutionScale !== undefined &&
    !(options.resolutionScale > 0 && Number.isFinite(options.resolutionScale))
  ) {
    throw new RangeError(
      "shaderRTT resolutionScale must be finite and positive.",
    );
  }
  const sampleUV = options.sampleUV ?? [0.5, 0.5];
  const value = b.expression(node);
  if (b.typeOf(value) !== "vec4") {
    throw new RangeError(
      "shaderRTT node must be vec4-valued; the internal target is a colour attachment.",
    );
  }
  b.output.color = value;
  const out = new ShaderGraphBuilder("screen");
  out.output.color = out.sampler(SHADER_RTT_TEXTURE, sampleUV);
  return {
    content: { kind: "graph", graph: b.graph() },
    output: { kind: "graph", graph: out.graph() },
    width: width ?? 1,
    height: height ?? 1,
    autoUpdate: options.autoUpdate ?? true,
    resolutionScale: options.resolutionScale ?? 1,
  };
}
