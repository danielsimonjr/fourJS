/**
 * Reads big-endian values in sequence. A read past the end of the view throws
 * a `RangeError`, so a view cut to one table keeps every read inside it.
 */
export class Cursor {
  readonly #view: DataView;
  position: number;

  constructor(view: DataView, position = 0) {
    this.#view = view;
    this.position = position;
  }

  get atEnd(): boolean {
    return this.position >= this.#view.byteLength;
  }

  u8(): number {
    const value = this.#view.getUint8(this.position);
    this.position += 1;
    return value;
  }

  i8(): number {
    const value = this.#view.getInt8(this.position);
    this.position += 1;
    return value;
  }

  u16(): number {
    const value = this.#view.getUint16(this.position);
    this.position += 2;
    return value;
  }

  i16(): number {
    const value = this.#view.getInt16(this.position);
    this.position += 2;
    return value;
  }

  u32(): number {
    const value = this.#view.getUint32(this.position);
    this.position += 4;
    return value;
  }

  i32(): number {
    const value = this.#view.getInt32(this.position);
    this.position += 4;
    return value;
  }

  /** A signed 2.14 fixed-point number. */
  f2dot14(): number {
    return this.i16() / 16384;
  }
}

/** The bytes from `start` up to `end`, or a `RangeError` when they are not in the view. */
export function slice(view: DataView, start: number, end: number): DataView {
  if (start > end || end > view.byteLength) {
    throw new RangeError(
      `Bytes ${start} to ${end} are outside ${view.byteLength} bytes of data`,
    );
  }
  return new DataView(view.buffer, view.byteOffset + start, end - start);
}
