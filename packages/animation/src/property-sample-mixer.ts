import type { PropertyBinding } from "./binding.js";
import { layoutFor } from "./track.js";
import { equalAnimationValue, type ValueAdapter } from "./values.js";

/** Blends two weighted normal samples with the reference midpoint selection rule for discrete values. */
export function mixPropertySamples(
  adapter: ValueAdapter<unknown>,
  from: unknown,
  to: unknown,
  ratio: number,
): unknown {
  if (adapter.kind === "boolean" || adapter.kind === "discrete")
    return ratio >= 0.5 ? to : from;
  return adapter.lerp(from, to, ratio, from);
}

/** Accumulates normal and additive samples on a single bound property without requiring animation clips or an action clock. */
export class PropertySampleMixer {
  #original: unknown;
  #normal: unknown;
  #additive: unknown;
  #previous: unknown;
  #identity: unknown;
  #weight = 0;
  #addWeight = 0;
  readonly #adapter: ValueAdapter<unknown>;
  readonly #discrete: boolean;
  constructor(readonly binding: PropertyBinding) {
    const a = (this.#adapter = binding.adapter),
      value = binding.get();
    this.#original = a.clone(value);
    this.#normal = a.clone(value);
    this.#additive = a.clone(value);
    this.#previous = a.clone(value);
    this.#discrete = a.kind === "boolean" || a.kind === "discrete";
    const layout = layoutFor(a.kind);
    this.#identity = this.#discrete
      ? a.clone(value)
      : layout
        ? layout.write(new Float64Array(layout.size), 0, a.clone(value))
        : (a.clone(value) as { identity(): unknown }).identity();
  }
  /** Captures a new rest pose and discards pending samples. */
  saveOriginalState(): void {
    const a = this.#adapter,
      value = this.binding.get();
    this.#original = a.copy(value, this.#original);
    this.#previous = a.copy(value, this.#previous);
    if (this.#discrete) this.#identity = this.#original;
    this.#weight = this.#addWeight = 0;
  }
  /** Adds a weighted absolute property sample to the current frame. */
  accumulate(sample: unknown, weight: number): void {
    if (!(weight > 0)) return;
    this.#weight += weight;
    this.#normal =
      this.#weight === weight
        ? this.#adapter.copy(sample, this.#normal)
        : mixPropertySamples(
            this.#adapter,
            this.#normal,
            sample,
            weight / this.#weight,
          );
  }
  /** Adds a delta, with quaternion deltas composed in submission order. */
  accumulateAdditive(sample: unknown, weight: number): void {
    if (!(weight > 0)) return;
    if (!this.#addWeight)
      this.#additive = this.#adapter.copy(this.#identity, this.#additive);
    this.#addWeight += weight;
    this.#additive = this.#discrete
      ? mixPropertySamples(this.#adapter, this.#additive, sample, weight)
      : this.#adapter.add(this.#additive, sample, weight, this.#additive);
  }
  /** Writes a changed pose and clears the accumulators for the next frame. */
  apply(): void {
    if (this.#weight < 1)
      this.#normal = mixPropertySamples(
        this.#adapter,
        this.#normal,
        this.#original,
        1 - this.#weight,
      );
    if (this.#addWeight)
      this.#normal = this.#discrete
        ? this.#additive
        : this.#adapter.add(this.#normal, this.#additive, 1, this.#normal);
    if (!equalAnimationValue(this.#adapter, this.#normal, this.#previous)) {
      this.binding.set(this.#normal);
      this.#previous = this.#adapter.copy(this.#normal, this.#previous);
    }
    this.#weight = this.#addWeight = 0;
  }
  /** Restores the captured value, including the separate baselines of a composite binding. */
  restoreOriginalState(): void {
    if (this.binding.restore) this.binding.restore();
    else this.binding.set(this.#original);
    this.#previous = this.#adapter.copy(this.#original, this.#previous);
    this.#weight = this.#addWeight = 0;
  }
}
