import { MaterialUniformGroup } from "@fourjs/materials";
import { Matrix2, Matrix3 } from "@fourjs/math";
import { isRenderTargetTexture } from "@fourjs/render";
import { Color } from "./basic.js";
import { StaticDrawUsage } from "./constants.js";
import { EventDispatcher } from "./events.js";
import { Vector2 } from "./math.js";
import type { Texture } from "./texture.js";
import {
  type UniformInput,
  uniformComponents,
  uniformType,
} from "./uniform-value.js";

function duplicate(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Matrix2) return new Matrix2().fromArray(value.elements);
  if (Array.isArray(value)) return value.map(duplicate);
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    return (value as Uint8Array).slice();
  }
  if ("clone" in value && typeof value.clone === "function")
    return (value as { clone(): unknown }).clone();
  return value;
}

/** A mutable uniform cell. Clones own the copied math values and texture handles. */
export class Uniform<T = unknown> {
  readonly isUniform = true;
  constructor(public value: T) {}
  clone(): Uniform<T> {
    return new Uniform(duplicate(this.value) as T);
  }
}

type Slot = Uniform | Uniform[];
let nextGroupId = 0;

/** Ordered uniforms with an explicit snapshot bridge to native node materials. */
export class UniformsGroup extends EventDispatcher {
  readonly id = nextGroupId++;
  readonly isUniformsGroup = true;
  name = "";
  usage: number = StaticDrawUsage;
  uniforms: Slot[] = [];
  add(slot: Slot): this {
    this.uniforms.push(slot);
    return this;
  }
  remove(slot: Slot): this {
    const index = this.uniforms.indexOf(slot);
    if (index >= 0) this.uniforms.splice(index, 1);
    return this;
  }
  setName(name: string): this {
    this.name = name;
    return this;
  }
  setUsage(usage: number): this {
    this.usage = usage;
    return this;
  }
  copy(source: UniformsGroup): this {
    const copied = source.uniforms.map((entry) =>
      Array.isArray(entry) ? entry.map((cell) => cell.clone()) : entry.clone(),
    );
    this.name = source.name;
    this.usage = source.usage;
    this.uniforms = copied;
    return this;
  }
  clone(): UniformsGroup {
    return new UniformsGroup().copy(this);
  }
  /** Give one shader declaration name per cell in order, flattening array slots. The caller owns the result. */
  toMaterialGroup(names: readonly string[]): MaterialUniformGroup {
    const cells = this.uniforms.flat();
    if (names.length !== cells.length)
      throw new RangeError("Provide one name per uniform.");
    const group = new MaterialUniformGroup();
    for (const [i, cell] of cells.entries()) {
      const value = cell.value as UniformInput;
      group.add(names[i], uniformType(value), uniformComponents(value));
    }
    return group;
  }
  dispose(): this {
    this.dispatchEvent({ type: "dispose" });
    return this;
  }
}

type Dictionary = Record<string, { value: unknown }>;
type Merged<
  S extends readonly Dictionary[],
  Result = Record<never, never>,
> = S extends readonly [
  infer Head extends Dictionary,
  ...infer Rest extends Dictionary[],
]
  ? Merged<Rest, Omit<Result, keyof Head> & Head>
  : number extends S["length"]
    ? Dictionary
    : Result;

function clone<T extends Dictionary>(source: T): T {
  return Object.fromEntries(
    Object.entries(source).map(([name, cell]) => [
      name,
      cell instanceof Uniform
        ? new Uniform(
            isRenderTargetTexture(cell.value) ? null : duplicate(cell.value),
          )
        : Object.fromEntries(
            Object.entries(cell).map(([key, value]) => [
              key,
              isRenderTargetTexture(value) ? null : duplicate(value),
            ]),
          ),
    ]),
  ) as T;
}

/** Clone uniform records. Later names replace earlier declarations before copying owned resources. */
export const UniformsUtils = {
  clone,
  /** Copy the final declaration for each name, including math values and texture handles. */
  merge<const S extends readonly Dictionary[]>(sources: S): Merged<S> {
    const selected = Object.fromEntries(
      sources.flatMap((source) => Object.entries(source)),
    );
    return clone(selected) as Merged<S>;
  },
};

function templates() {
  const map = (): { value: Texture | null } => ({ value: null });
  const transform = () => ({ value: new Matrix3() });
  return {
    common: {
      diffuse: { value: new Color(0xffffff) },
      opacity: { value: 1 },
      map: map(),
      mapTransform: transform(),
      alphaMap: map(),
      alphaMapTransform: transform(),
      alphaTest: { value: 0 },
    },
    fog: {
      fogDensity: { value: 0.00025 },
      fogNear: { value: 1 },
      fogFar: { value: 2000 },
      fogColor: { value: new Color(0xffffff) },
    },
    normalmap: {
      normalMap: map(),
      normalMapTransform: transform(),
      normalScale: { value: new Vector2(1, 1) },
    },
    bumpmap: {
      bumpMap: map(),
      bumpMapTransform: transform(),
      bumpScale: { value: 1 },
    },
    displacementmap: {
      displacementMap: map(),
      displacementMapTransform: transform(),
      displacementScale: { value: 1 },
      displacementBias: { value: 0 },
    },
    roughnessmap: { roughnessMap: map(), roughnessMapTransform: transform() },
    metalnessmap: { metalnessMap: map(), metalnessMapTransform: transform() },
    emissivemap: { emissiveMap: map(), emissiveMapTransform: transform() },
    aomap: {
      aoMap: map(),
      aoMapTransform: transform(),
      aoMapIntensity: { value: 1 },
    },
    lightmap: {
      lightMap: map(),
      lightMapTransform: transform(),
      lightMapIntensity: { value: 1 },
    },
    specularmap: { specularMap: map(), specularMapTransform: transform() },
  };
}

/** Reusable common, fog and surface map values. Clone before editing. */
export const UniformsLib = /* @__PURE__ */ templates();
