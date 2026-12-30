import {
  Matrix2,
  Matrix3,
  Matrix4,
  Vector2,
  Vector3,
  Vector4,
} from "@fourjs/math";
import {
  type NodeMaterial,
  type ShaderGraphBuilder,
  type ShaderFloatType,
  ShaderFrameClock,
  shaderDeltaTime,
  shaderTime,
  shaderFrameId,
  SHADER_TIME_UNIFORM,
  SHADER_DELTA_TIME_UNIFORM,
  SHADER_FRAME_ID_UNIFORM,
  MAX_SHADER_GRAPH_NODES,
} from "@fourjs/materials";
import {
  setShaderDrawHooks,
  updateShaderToneMappingExposure,
  type ShaderDrawContext,
} from "@fourjs/render";
import { Color } from "./basic.js";
import { tslAttributeHooks } from "./tsl-attribute-bindings.js";
import {
  node,
  snapshot,
  array,
  type TslArray,
  type TslInput,
  type TslNode,
} from "./tsl-core.js";

/** Floating-point uniforms supported by the native typed transport. */
export type UniformInput =
  number | Vector2 | Vector3 | Vector4 | Matrix2 | Matrix3 | Matrix4 | Color;
/** A deferred value that can be updated between draws without rebuilding the shader. */
export type TslUniform<T extends UniformInput> = TslNode & {
  value: T;
  readonly isUniformNode: true;
};

function typeFor(value: UniformInput): ShaderFloatType {
  if (typeof value === "number") return "float";
  if (value instanceof Vector2) return "vec2";
  if (value instanceof Vector3 || value instanceof Color) return "vec3";
  if (value instanceof Vector4) return "vec4";
  if (value instanceof Matrix2) return "mat2";
  if (value instanceof Matrix3) return "mat3";
  if (value instanceof Matrix4) return "mat4";
  throw new TypeError("Expected a numeric, vector, matrix or color uniform.");
}
type Slot = { type: ShaderFloatType; read: () => UniformInput };
const slots = /* @__PURE__ */ new WeakMap<
  ShaderGraphBuilder,
  Map<string, Slot>
>();
function register(builder: ShaderGraphBuilder, slot: Slot) {
  let table = slots.get(builder);
  if (!table) slots.set(builder, (table = new Map<string, Slot>()));
  const name = "fourValue" + table.size;
  table.set(name, slot);
  return builder.uniform(name, slot.type);
}
function checked(value: UniformInput, expected?: ShaderFloatType | "color") {
  const type = typeFor(value);
  if (
    expected !== undefined &&
    type !== (expected === "color" ? "vec3" : expected)
  )
    throw new TypeError("Mismatched uniform type.");
  return type;
}

/** Give a mutable CPU value a stable slot in each graph that reads it. */
export function uniform<T extends UniformInput>(
  initial: T,
  expected?: ShaderFloatType | "color",
): TslUniform<T extends number ? number : T> {
  const cell = { value: initial };
  const slot = { type: checked(initial, expected), read: () => cell.value };
  return node((builder) => register(builder, slot), false, cell) as TslUniform<
    T extends number ? number : T
  >;
}

/** Capture a fixed number of uniform elements. Replace or mutate entries before drawing. */
export function uniformArray<T extends UniformInput>(
  values: T[],
  expected?: ShaderFloatType | "color",
): TslArray {
  if (!values.length || values.length > MAX_SHADER_GRAPH_NODES)
    throw new RangeError("Invalid uniform array length.");
  const type = checked(values[0], expected);
  return array(
    values.map((value, index) => {
      const slot = { type: checked(value, type), read: () => values[index] };
      return node((builder) => register(builder, slot));
    }),
  );
}

/** Seconds since this renderer first drew a graph reading time or deltaTime. */
export const time = /* @__PURE__ */ node(shaderTime);
/** Seconds since the previous frame that read time or deltaTime on this renderer. */
export const deltaTime = /* @__PURE__ */ node(shaderDeltaTime);
/** One-based frame ordinal. */
export const frameId = /* @__PURE__ */ node(shaderFrameId);

function oscillator(wave: "sine" | "triangle" | "sawtooth" | "square") {
  return (phase: TslInput = time): TslNode => {
    const read = snapshot(phase);
    return node((builder) => builder.oscillator(wave, read(builder)));
  };
}
/** Unit-period sinusoid starting at zero. */
export const oscSine = /* @__PURE__ */ oscillator("sine");
/** Binary step in the second half of each cycle. */
export const oscSquare = /* @__PURE__ */ oscillator("square");
/** Linear ramp over the fractional part of a period. */
export const oscSawtooth = /* @__PURE__ */ oscillator("sawtooth");
/** Unit-period triangle. */
export const oscTriangle = /* @__PURE__ */ oscillator("triangle");
/** MaterialX elapsed time. */
export function mx_timer(): TslNode {
  return time;
}

const clocks = /* @__PURE__ */ new WeakMap<
  object,
  { stamp: number; clock: ShaderFrameClock }
>();
function frame({ renderer, frameNumber }: ShaderDrawContext) {
  let entry = clocks.get(renderer);
  if (!entry)
    clocks.set(
      renderer,
      (entry = { stamp: -1, clock: new ShaderFrameClock() }),
    );
  if (entry.stamp !== frameNumber) {
    entry.clock.update();
    entry.stamp = frameNumber;
  }
  return entry.clock;
}
function apply(material: NodeMaterial, name: string, slot: Slot) {
  const value = slot.read();
  checked(value, slot.type);
  material.setUniform(
    name,
    typeof value === "number"
      ? value
      : "elements" in value
        ? value.elements
        : value.toArray(),
  );
}

/** Connect only the reachable uniforms from this graph to its native draw callback. */
export function bindTslUniforms(
  builder: ShaderGraphBuilder,
  material: NodeMaterial,
) {
  const names = new Set(material.reflection.uniforms.map((u) => u.name));
  const active = Array.from(slots.get(builder) ?? []).filter(([name]) =>
    names.has(name),
  );
  const seconds = names.has(SHADER_TIME_UNIFORM),
    delta = names.has(SHADER_DELTA_TIME_UNIFORM),
    index = names.has(SHADER_FRAME_ID_UNIFORM);
  const exposure = names.has("fourToneMappingExposure");
  const hooks = tslAttributeHooks(builder, material);
  if (!active.length && !seconds && !delta && !index && !exposure && !hooks)
    return;
  for (const [name, slot] of active) apply(material, name, slot);
  setShaderDrawHooks(material, {
    ...hooks,
    frame(context) {
      for (const [name, slot] of active) apply(material, name, slot);
      if (exposure) updateShaderToneMappingExposure(context);
      if (index)
        material.setUniform(SHADER_FRAME_ID_UNIFORM, context.frameNumber);
      if (seconds || delta) {
        const clock = frame(context);
        if (seconds) material.setUniform(SHADER_TIME_UNIFORM, clock.time);
        if (delta)
          material.setUniform(SHADER_DELTA_TIME_UNIFORM, clock.deltaTime);
      }
    },
  });
}
