import type {
  OutputTransformEffect,
  RenderTargetTexture,
  ScreenEffect,
  Texture as NativeTexture,
} from "@fourjs/render";

/** Single Three-style uniform container entry. */
export interface CompatUniformEntry<T = unknown> {
  value: T;
}

/** Mutable map of named Three-style uniforms. */
export type CompatUniformMap = Record<string, CompatUniformEntry>;

/** Runtime sizing and output-transform context passed when building a native effect. */
export interface CompatShaderBuildContext {
  readonly width: number;
  readonly height: number;
  /** Uniform that the pass source (the read buffer) fills. */
  readonly textureID?: string;
  readonly toneMapping?: OutputTransformEffect["toneMapping"];
  readonly toneMappingExposure?: number;
}

/** Internal symbol identifying native fourJS typed screen-shader descriptors (RFC 0012). */
export const TYPED_SHADER_EFFECT_BUILDER: unique symbol = Symbol(
  "fourjs.typedShaderEffectBuilder",
);

/** Builder callback turning live cloned uniforms into a native `@fourjs/render` ScreenEffect. */
export type TypedShaderEffectBuilder = (
  uniforms: CompatUniformMap,
  context: CompatShaderBuildContext,
) => ScreenEffect;

/**
 * Typed screen-space shader descriptor backed by `@fourjs/render`'s closed
 * screen-effect IR (never compiles arbitrary GLSL source strings, per RFC 0012).
 */
export interface CompatTypedShaderDescriptor<
  U extends CompatUniformMap = CompatUniformMap,
> {
  readonly name: string;
  readonly uniforms: U;
  readonly [TYPED_SHADER_EFFECT_BUILDER]: TypedShaderEffectBuilder;
}

interface CloneableValue {
  clone(): unknown;
}

function isCloneable(value: unknown): value is CloneableValue {
  return (
    typeof value === "object" &&
    value !== null &&
    "clone" in value &&
    typeof (value as { clone?: unknown }).clone === "function"
  );
}

/** Deep-clones a Three-style uniform value (vectors, colors, arrays, typed arrays). */
export function cloneUniformValue(value: unknown): unknown {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneUniformValue(item));
  }
  if (ArrayBuffer.isView(value)) {
    const view = value as Uint8Array;
    return new (view.constructor as new (src: Uint8Array) => ArrayBufferView)(
      view,
    );
  }
  if (isCloneable(value)) {
    return value.clone();
  }
  return value;
}

/** Clones a uniform dictionary so each `ShaderPass` instance owns independent values. */
export function cloneUniforms(uniforms: CompatUniformMap): CompatUniformMap {
  const cloned: CompatUniformMap = {};
  for (const [key, entry] of Object.entries(uniforms)) {
    cloned[key] = { value: cloneUniformValue(entry.value) };
  }
  return cloned;
}

/** Reads a finite numeric uniform with fallback. */
export function readNumberUniform(
  uniforms: CompatUniformMap,
  key: string,
  fallback: number,
): number {
  const raw = uniforms[key]?.value;
  return typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
}

/** Reads a 2-component vector uniform (`{ x, y }` or `[x, y]`) with fallback. */
export function readVec2Uniform(
  uniforms: CompatUniformMap,
  key: string,
  fallback: readonly [number, number],
): [number, number] {
  const raw = uniforms[key]?.value;
  if (Array.isArray(raw) && raw.length >= 2) {
    const x = Number(raw[0]);
    const y = Number(raw[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) return [x, y];
  }
  if (typeof raw === "object" && raw !== null && "x" in raw && "y" in raw) {
    const x = Number((raw as { x: unknown }).x);
    const y = Number((raw as { y: unknown }).y);
    if (Number.isFinite(x) && Number.isFinite(y)) return [x, y];
  }
  return [fallback[0], fallback[1]];
}

/** Reads a 3-component vector uniform (`{ x, y, z }` or `[x, y, z]`) with fallback. */
export function readVec3Uniform(
  uniforms: CompatUniformMap,
  key: string,
  fallback: readonly [number, number, number],
): [number, number, number] {
  const raw = uniforms[key]?.value;
  if (Array.isArray(raw) && raw.length >= 3) {
    const x = Number(raw[0]);
    const y = Number(raw[1]);
    const z = Number(raw[2]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return [x, y, z];
    }
  }
  if (
    typeof raw === "object" &&
    raw !== null &&
    "x" in raw &&
    "y" in raw &&
    "z" in raw
  ) {
    const x = Number((raw as { x: unknown }).x);
    const y = Number((raw as { y: unknown }).y);
    const z = Number((raw as { z: unknown }).z);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return [x, y, z];
    }
  }
  return [fallback[0], fallback[1], fallback[2]];
}

/** Reads an RGB color uniform (`{ r, g, b }` or `[r, g, b]`) with fallback. */
export function readColorUniform(
  uniforms: CompatUniformMap,
  key: string,
  fallback: readonly [number, number, number],
): [number, number, number] {
  const raw = uniforms[key]?.value;
  if (
    typeof raw === "object" &&
    raw !== null &&
    "r" in raw &&
    "g" in raw &&
    "b" in raw
  ) {
    const r = Number((raw as { r: unknown }).r);
    const g = Number((raw as { g: unknown }).g);
    const b = Number((raw as { b: unknown }).b);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return readVec3Uniform(uniforms, key, fallback);
}

function isRenderTargetTexture(value: unknown): value is RenderTargetTexture {
  return (
    typeof value === "object" &&
    value !== null &&
    "isRenderTargetTexture" in value &&
    value.isRenderTargetTexture === true
  );
}

/** Resolves a native `@fourjs/render` {@link RenderTargetTexture} from a uniform or compat wrapper. */
export function resolveRenderTargetTexture(
  value: unknown,
): RenderTargetTexture | null {
  if (typeof value !== "object" || value === null) return null;
  if ("native" in value) {
    return resolveRenderTargetTexture(value.native);
  }
  return isRenderTargetTexture(value) ? value : null;
}

/** Resolves a native `@fourjs/render` texture or render-target texture from a uniform value. */
export function resolveNativeTexture(
  value: unknown,
): NativeTexture | RenderTargetTexture | null {
  if (typeof value !== "object" || value === null) return null;
  if ("native" in value) {
    return resolveNativeTexture(value.native);
  }
  if (isRenderTargetTexture(value)) {
    return value;
  }
  if ("dimension" in value && "id" in value) {
    return value as NativeTexture;
  }
  return null;
}

/** Checks whether `value` is a typed fourJS screen-shader descriptor. */
export function isTypedShaderDescriptor(
  value: unknown,
): value is CompatTypedShaderDescriptor {
  return (
    typeof value === "object" &&
    value !== null &&
    TYPED_SHADER_EFFECT_BUILDER in value &&
    typeof (value as Record<symbol, unknown>)[TYPED_SHADER_EFFECT_BUILDER] ===
      "function"
  );
}

/** Constructs a typed screen-shader descriptor with a non-enumerable native builder hook. */
export function createTypedShaderDescriptor<
  U extends CompatUniformMap,
  Extra extends Record<string, unknown> = Record<never, never>,
>(
  name: string,
  uniforms: U,
  buildEffect: TypedShaderEffectBuilder,
  extra?: Extra,
): CompatTypedShaderDescriptor<U> & Extra {
  const descriptor = Object.assign(
    { name, uniforms },
    extra,
  ) as CompatTypedShaderDescriptor<U> & Extra;
  Object.defineProperty(descriptor, TYPED_SHADER_EFFECT_BUILDER, {
    value: buildEffect,
    enumerable: false,
    configurable: false,
    writable: false,
  });
  return descriptor;
}
