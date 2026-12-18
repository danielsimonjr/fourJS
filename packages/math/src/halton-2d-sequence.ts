import { noteConstruction } from "./alloc-counter.js";

// Reflect the base-b digits of index across the radix point.
function radicalInverse(index: number, base: number): number {
  let value = 0;
  let place = 1;
  for (let i = index; i !== 0; i = Math.floor(i / base)) {
    place /= base;
    value += (i % base) * place;
  }
  return value;
}

/** A cyclic pair of centered Halton offsets. Computes samples on demand in constant storage. */
export class Halton2DSequence {
  #x = 0;
  #y = 0;
  #index = 0;
  #count = 0;
  #width = 1;
  #height = 1;
  readonly #baseX: number;
  readonly #baseY: number;

  /** Starts at sample one. Use positive integer counts and integer bases ≥2, preferably coprime. */
  constructor(count: number, baseX = 2, baseY = 3, width = 1, height = 1) {
    if (
      !Number.isSafeInteger(baseX) ||
      baseX < 2 ||
      !Number.isSafeInteger(baseY) ||
      baseY < 2
    )
      throw new RangeError(
        "Halton bases must be safe integers of at least two.",
      );
    this.#baseX = baseX;
    this.#baseY = baseY;
    this.setDimensions(width, height);
    this.regenerate(count);
    noteConstruction();
  }

  /** Current horizontal offset divided by width. */
  get x(): number {
    return this.#x;
  }

  /** Current vertical offset divided by height. */
  get y(): number {
    return this.#y;
  }

  /** Changes the cycle length and immediately returns to sample one. */
  regenerate(count: number): this {
    if (!Number.isSafeInteger(count) || count < 1)
      throw new RangeError(
        "Halton sample count must be a positive safe integer.",
      );
    this.#count = count;
    this.#index = 0;
    return this.next();
  }

  /** Changes the positive finite divisors starting with the next sample. */
  setDimensions(width: number, height: number): this {
    if (
      !Number.isFinite(width) ||
      width <= 0 ||
      !Number.isFinite(height) ||
      height <= 0
    )
      throw new RangeError("Halton dimensions must be positive and finite.");
    this.#width = width;
    this.#height = height;
    return this;
  }

  /** Advances one sample, wrapping to the first after the last. */
  next(): this {
    this.#index = this.#index === this.#count ? 1 : this.#index + 1;
    this.#x = (radicalInverse(this.#index, this.#baseX) - 0.5) / this.#width;
    this.#y = (radicalInverse(this.#index, this.#baseY) - 0.5) / this.#height;
    return this;
  }
}
