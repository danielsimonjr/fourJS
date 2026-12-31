import {
  PropertySampleMixer,
  type PropertyBinding as NativeBinding,
} from "@fourjs/animation";
import {
  PropertyBinding,
  CompositeBinding,
  mixerFormat,
  unpackSample,
} from "./property-binding.js";

/**
 * Accumulate packed samples from the first valueSize entries of buffer.
 * Each active member has an independent rest pose. The native mixer handles
 * vector blends, quaternion composition and discrete selection.
 */
export class PropertyMixer<
  T extends string =
    "bool" | "string" | "number" | "vector" | "color" | "quaternion",
> {
  readonly buffer: T extends "bool" | "string"
    ? (string | boolean)[]
    : Float64Array;
  referenceCount = 0;
  useCount = 0;
  cumulativeWeight = 0;
  cumulativeWeightAdditive = 0;
  readonly #format: ReturnType<typeof mixerFormat>;
  readonly #mixers = new WeakMap<NativeBinding, PropertySampleMixer>();
  constructor(
    readonly binding: PropertyBinding | CompositeBinding,
    typeName: T,
    readonly valueSize: number,
  ) {
    this.#format = mixerFormat(binding.path, typeName, valueSize);
    if (
      !this.#format.size &&
      (!(binding instanceof PropertyBinding) ||
        binding.lanes.length !== valueSize)
    )
      throw new RangeError(
        "Morph mixer width differs from the target palette.",
      );
    this.buffer = (
      typeName === "bool" || typeName === "string"
        ? new Array<string | boolean>(valueSize * 5)
        : new Float64Array(valueSize * (typeName === "quaternion" ? 6 : 5))
    ) as typeof this.buffer;
    this.saveOriginalState();
  }
  #members() {
    return this.binding instanceof PropertyBinding
      ? this.binding.lanes
      : this.binding.bindings.map((binding) => binding.native);
  }
  #mixer(key: NativeBinding) {
    let mixer = this.#mixers.get(key);
    if (!mixer) {
      mixer = new PropertySampleMixer(key);
      this.#mixers.set(key, mixer);
    }
    return mixer;
  }
  #clear() {
    this.cumulativeWeight = this.cumulativeWeightAdditive = 0;
  }
  saveOriginalState() {
    for (const member of this.#members())
      this.#mixer(member).saveOriginalState();
    this.#clear();
    for (const i of [1, 2, 3])
      this.binding.getValue(this.buffer, this.valueSize * i);
  }
  restoreOriginalState() {
    for (const member of this.#members())
      this.#mixer(member).restoreOriginalState();
    this.#clear();
  }
  accumulate(accuIndex: number, weight: number) {
    checkIndex(accuIndex);
    this.#accumulate(weight, false);
  }
  accumulateAdditive(weight: number) {
    this.#accumulate(weight, true);
  }
  #accumulate(weight: number, additive: boolean) {
    const key = additive ? "cumulativeWeightAdditive" : "cumulativeWeight";
    if (!Number.isFinite(this[key] + weight) || weight < 0)
      throw new RangeError("Expected a finite nonnegative animation weight.");
    if (!weight) return;
    const packed = !this.#format.size;
    if (
      packed &&
      !(this.buffer as Float64Array)
        .subarray(0, this.valueSize)
        .every((v) => Number.isFinite(Math.fround(v)))
    )
      throw new TypeError("Expected finite morph influences.");
    const shared = packed
      ? undefined
      : unpackSample(this.#format, this.buffer, 0);
    let i = 0;
    for (const member of this.#members()) {
      const value = packed ? this.buffer[i++] : shared;
      const mixer = this.#mixer(member);
      if (additive) mixer.accumulateAdditive(value, weight);
      else mixer.accumulate(value, weight);
    }
    this[key] += weight;
  }
  apply(accuIndex: number) {
    checkIndex(accuIndex);
    for (const member of this.#members()) this.#mixer(member).apply();
    this.binding.getValue(this.buffer, (accuIndex + 1) * this.valueSize);
    this.#clear();
  }
}

function checkIndex(index: number) {
  if (index !== 0 && index !== 1)
    throw new RangeError("Animation accumulator index must be 0 or 1.");
}
