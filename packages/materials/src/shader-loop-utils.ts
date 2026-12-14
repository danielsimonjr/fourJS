/**
 * r187 `nodes/utils` loop, event, debug, sampling, rotation and mip helpers
 * (three@0.187.0). Mirrors
 * {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/utils/LoopNode.js}
 * `LoopNode`, `EventNode`, `DebugNode`, `SampleNode`, `RotateNode` and
 * `MaxMipLevelNode`.
 */
import type { EulerOrder } from "@fourjs/math";
import {
  ShaderExpression,
  type ShaderGraphBuilder,
  type ShaderOperand,
} from "./node-material-builder.js";
import { ShaderFunction } from "./shader-function.js";
import { rotateShaderPosition } from "./shader-uv.js";
import type { MaterialTexture } from "./texture.js";

/** Stage whose emitted statement a {@link ShaderDebugReport} describes. */
export type ShaderDebugStage = "vertex" | "fragment";

/**
 * What r187's `DebugNode` callback receives at code-generation time, sampled
 * from the graph that fourJS compiles instead of a finished shader string.
 */
export interface ShaderDebugReport {
  /** Index of the inspected node in the built graph. */
  readonly nodeId: number;
  /** Value type of the inspected node. */
  readonly type: string;
  /** Stage that will read the node. Surface graphs read colour in the fragment stage. */
  readonly stage: ShaderDebugStage;
  /** The `n<id>` reference a backend emits for the node. */
  readonly snippet: string;
}

/** Bounded loop parameters — r187 `LoopNode`'s `{ start, end, type, update }` subset. */
export interface ShaderLoopNodeOptions {
  /** Iteration count for the loop body. Fractional values truncate toward zero per fragment. */
  readonly count: ShaderOperand;
  /**
   * Largest iteration count the compiled graph may carry. r187 emits a real
   * `for` statement; fourJS unrolls a bounded fold, so the count must have a
   * statically known ceiling.
   */
  readonly maximum: number;
  /** Value before the first iteration. Defaults to zero. */
  readonly start?: ShaderOperand;
  /** Scalar increment applied when no `body` is supplied. Defaults to one. */
  readonly step?: ShaderOperand;
  /** Runs once per iteration with the accumulator and the zero-based loop index. */
  readonly body?: (
    value: ShaderExpression,
    index: ShaderExpression,
  ) => ShaderOperand;
}

/**
 * r187 `Loop()` for a bounded iteration count: accumulates `step` (or the
 * result of `body`) over `count` iterations. Unbounded `while` loops stay out
 * of the offline transpiler, so `maximum` is required.
 */
export function shaderLoopNode(
  builder: ShaderGraphBuilder,
  options: ShaderLoopNodeOptions,
): ShaderExpression {
  const { count, maximum, start = 0, step = 1, body } = options;
  if (!Number.isSafeInteger(maximum) || maximum < 1)
    throw new RangeError(
      "shaderLoopNode requires a positive integer iteration ceiling.",
    );
  const limit = builder.expression(count);
  if (builder.typeOf(limit) !== "float")
    throw new RangeError("shaderLoopNode count must be a scalar.");
  if (body !== undefined)
    return builder.fold(limit, maximum, start, (value, index) =>
      body(value, builder.constant(index)),
    );
  const increment = builder.expression(step);
  return builder.fold(limit, maximum, start, (value) => value.add(increment));
}

/**
 * r187 `FunctionOverloadingNode` / `overloadingFn`: calls the declaration whose
 * parameter types best match the arguments, falling back to declaration order
 * on a tie.
 */
export function shaderFunctionOverloadingNode(
  builder: ShaderGraphBuilder,
  functions: readonly ShaderFunction[],
  ...operands: readonly ShaderOperand[]
): ShaderExpression {
  return ShaderFunction.overload(...functions)(builder, ...operands);
}

/** Update frequency an event is dispatched at — the r187 `NodeUpdateType` values. */
export type ShaderEventUpdateType = "none" | "object" | "render" | "frame";

/** Event types r187's `EventNode` understands. */
export type ShaderEventType =
  | "object"
  | "material"
  | "frame"
  | "afterObject"
  | "beforeObject"
  | "beforeMaterial"
  | "beforeFrame"
  | "beforeRenderPipeline"
  | "afterRenderPipeline";

/** Phase each r187 event type fires in, as `[update, before, after]`. */
const EVENT_PHASES: Readonly<
  Record<
    ShaderEventType,
    readonly [
      ShaderEventUpdateType,
      ShaderEventUpdateType,
      ShaderEventUpdateType,
    ]
  >
> = {
  object: ["object", "none", "none"],
  material: ["render", "none", "none"],
  frame: ["frame", "none", "none"],
  afterObject: ["none", "none", "object"],
  beforeObject: ["none", "object", "none"],
  beforeMaterial: ["none", "render", "none"],
  beforeFrame: ["none", "frame", "none"],
  beforeRenderPipeline: ["none", "none", "none"],
  afterRenderPipeline: ["none", "none", "none"],
};

const NO_PHASE = ["none", "none", "none"] as const;

/**
 * r187 `EventNode`: records the update phase an event fires in and invokes the
 * callback from the matching `update`/`updateBefore`/`updateAfter` hook. Pair
 * {@link ShaderEventNode.updateType} with `@fourjs/render`'s
 * `scheduleShaderUpdate` to run the callback at that boundary. Pipeline types
 * (`beforeRenderPipeline`, `afterRenderPipeline`) leave those phases `none`;
 * {@link ShaderEventNode.setup} registers them on the pipeline context.
 */
export class ShaderEventNode {
  readonly eventType: string;
  readonly callback: (frame: unknown) => void;
  readonly updateType: ShaderEventUpdateType;
  readonly updateBeforeType: ShaderEventUpdateType;
  readonly updateAfterType: ShaderEventUpdateType;

  constructor(eventType: string, callback: (frame: unknown) => void) {
    if (typeof callback !== "function")
      throw new TypeError("ShaderEventNode requires a callback function.");
    const [update, before, after] = Object.hasOwn(EVENT_PHASES, eventType)
      ? EVENT_PHASES[eventType as ShaderEventType]
      : NO_PHASE;
    this.eventType = eventType;
    this.callback = callback;
    this.updateType = update;
    this.updateBeforeType = before;
    this.updateAfterType = after;
  }

  /** Pipeline events must register again when the pipeline is rebuilt. */
  isCacheable(): boolean {
    return false;
  }

  /**
   * Register a pipeline hook during setup. The host owns both callback lists
   * and invokes them around execution. Ordinary update events leave them alone.
   */
  setup(builder: {
    context: {
      onBeforePipelineCallbacks?: ((frame: unknown) => void)[];
      onAfterPipelineCallbacks?: ((frame: unknown) => void)[];
    };
  }): null {
    if (this.eventType === "beforeRenderPipeline")
      builder.context.onBeforePipelineCallbacks?.push(this.callback);
    else if (this.eventType === "afterRenderPipeline")
      builder.context.onAfterPipelineCallbacks?.push(this.callback);
    return null;
  }

  /** r187 `EventNode.update(frame)`. */
  update(frame: unknown): void {
    this.callback(frame);
  }

  /** r187 `EventNode.updateBefore(frame)`. */
  updateBefore(frame: unknown): void {
    this.callback(frame);
  }

  /** r187 `EventNode.updateAfter(frame)`. */
  updateAfter(frame: unknown): void {
    this.callback(frame);
  }
}

/** r187 `EventNode(eventType, callback)`. */
export function shaderEventNode(
  eventType: ShaderEventType,
  callback: (frame: unknown) => void,
): ShaderEventNode {
  return new ShaderEventNode(eventType, callback);
}

/**
 * r187 `DebugNode`: returns `value` unchanged and reports where the node sits in
 * the graph. Without a callback r187 logs the generated shader; fourJS reports
 * the same node reference to the caller instead of writing to the console.
 */
export function shaderDebugNode(
  builder: ShaderGraphBuilder,
  value: ShaderOperand,
  callback?: (report: ShaderDebugReport) => void,
): ShaderExpression {
  const inner = builder.expression(value);
  if (callback !== undefined) {
    if (typeof callback !== "function")
      throw new TypeError("shaderDebugNode callback must be a function.");
    callback({
      nodeId: inner.nodeId,
      type: builder.typeOf(inner),
      stage: "fragment",
      snippet: `n${String(inner.nodeId)}`,
    });
  }
  return inner;
}

/**
 * r187 `SampleNode` / `sample(callback, uv)`: evaluates `evaluate` with the
 * geometry UV, or with the supplied coordinate node.
 */
export function shaderSampleNode(
  builder: ShaderGraphBuilder,
  evaluate: (uv: ShaderExpression) => ShaderOperand,
  uv?: ShaderOperand,
): ShaderExpression {
  if (typeof evaluate !== "function")
    throw new TypeError("shaderSampleNode requires an evaluation callback.");
  return builder.sample(
    (coordinate) => builder.expression(evaluate(coordinate)),
    uv === undefined ? builder.uv() : uv,
  );
}

/**
 * r187 `RotateNode` / `rotate(position, rotation, order)`: rotates a `vec2` by a
 * scalar angle, or a `vec3` by Euler angles in radians.
 */
export function shaderRotateNode(
  builder: ShaderGraphBuilder,
  position: ShaderOperand,
  rotation: ShaderOperand,
  order: EulerOrder = "XYZ",
): ShaderExpression {
  return rotateShaderPosition(
    builder,
    builder.expression(position),
    rotation,
    order,
  );
}

/**
 * r187 `MaxMipLevelNode` / `maxMipLevel(textureNode)`: `log2` of the largest
 * base-level face dimension of a bound texture.
 */
export function shaderMaxMipLevelNode(
  builder: ShaderGraphBuilder,
  texture: string,
  dimension: MaterialTexture["dimension"] = "2d",
): ShaderExpression {
  return builder.maxMipLevel(texture, dimension);
}
