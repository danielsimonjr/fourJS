import {
  type UniformInput,
  uniformType,
  uniformComponents,
} from "./uniform-value.js";
export type { UniformInput } from "./uniform-value.js";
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
import { tslAttributeHooks } from "./tsl-attribute-bindings.js";
import { syncTslStorage } from "./tsl-storage-registry.js";
import {
  node,
  snapshot,
  array,
  type TslArray,
  type TslInput,
  type TslNode,
} from "./tsl-core.js";

/** A deferred value that can be updated between draws without rebuilding the shader. */
export type TslUniform<T extends UniformInput> = TslNode & {
  value: T;
  readonly isUniformNode: true;
};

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
  const type = uniformType(value);
  if (
    expected !== undefined &&
    type !== (expected === "color" ? "vec3" : expected)
  )
    throw new TypeError("Mismatched uniform type.");
  return type;
}

/** Keep a built-in material property live through the same typed draw hook as authored uniforms. */
export function materialValue(
  builder: ShaderGraphBuilder,
  read: () => UniformInput,
) {
  return register(builder, { type: checked(read()), read });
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
  material.setUniform(name, uniformComponents(value));
}

/** Connect only the reachable uniforms from this graph to its native draw callback. */
export function bindTslUniforms(
  builder: ShaderGraphBuilder,
  material: NodeMaterial,
  onMaterial?: (context: ShaderDrawContext) => void,
) {
  const names = new Set(material.reflection.uniforms.map((u) => u.name));
  const active = Array.from(slots.get(builder) ?? []).filter(([name]) =>
    names.has(name),
  );
  const seconds = names.has(SHADER_TIME_UNIFORM),
    delta = names.has(SHADER_DELTA_TIME_UNIFORM),
    index = names.has(SHADER_FRAME_ID_UNIFORM);
  const exposure = names.has("fourToneMappingExposure");
  const hasStorage = material.reflection.storage.length > 0;
  const hooks = tslAttributeHooks(builder, material);
  if (
    !active.length &&
    !seconds &&
    !delta &&
    !index &&
    !exposure &&
    !hasStorage &&
    !hooks &&
    !onMaterial
  )
    return;
  for (const [name, slot] of active) apply(material, name, slot);
  setShaderDrawHooks(material, {
    ...hooks,
    material:
      onMaterial && hooks?.material
        ? (context) => {
            hooks.material?.(context);
            onMaterial(context);
          }
        : (onMaterial ?? hooks?.material),
    frame(context) {
      if (hasStorage) syncTslStorage(material);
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
