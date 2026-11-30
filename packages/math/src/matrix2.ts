import { noteConstruction } from "./alloc-counter.js";

/** A mutable 2×2 matrix with a stable, column-major element buffer. */
export class Matrix2 {
  /** Double-precision elements indexed by column * 2 + row. */
  readonly elements = new Float64Array(4);

  /** Optional owner callback fired after a mutator has written every element. */
  onChanged?: () => void;

  /** Identifies a two-dimensional matrix across module boundaries. */
  get isMatrix2(): true {
    return true;
  }

  /** Constructs the identity or accepts all four entries in row-major order. */
  constructor(...rows: [] | [number, number, number, number]) {
    if (rows.length) this.set(...rows);
    else this.identity();
    noteConstruction();
  }

  /** Sets the two rows in order. */
  set(n11: number, n12: number, n21: number, n22: number): this {
    const e = this.elements;
    e[0] = n11;
    e[1] = n21;
    e[2] = n12;
    e[3] = n22;
    this.onChanged?.();
    return this;
  }

  /** Restores the identity matrix. */
  identity(): this {
    return this.set(1, 0, 0, 1);
  }

  /** Reads four column-major entries starting at offset. */
  fromArray(values: ArrayLike<number>, offset = 0): this {
    return this.set(
      values[offset],
      values[offset + 2],
      values[offset + 1],
      values[offset + 3],
    );
  }
}
