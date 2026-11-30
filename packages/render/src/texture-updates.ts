import { Rectangle2 } from "@fourjs/math";

/** Bounded change history. Readers never consume another backend's updates. */
export class TextureUpdates {
  // The texture revision supplies the ring slot. Reuse owned rectangles after warmup.
  #regions?: Rectangle2[];
  #firstVersion = 0;
  #lastVersion = 0;

  add(
    version: number,
    region: Rectangle2 | null,
    width: number,
    height: number,
  ): void {
    if (region === null) {
      this.#firstVersion = this.#lastVersion = version;
      return;
    }
    const { x, y, width: w, height: h } = region;
    if (
      !Number.isSafeInteger(x) ||
      !Number.isSafeInteger(y) ||
      !Number.isSafeInteger(w) ||
      !Number.isSafeInteger(h) ||
      x < 0 ||
      y < 0 ||
      w < 1 ||
      h < 1 ||
      x + w > width ||
      y + h > height
    ) {
      throw new RangeError(
        "Texture dirty region must be a nonempty integer rectangle inside the texture.",
      );
    }
    const ring = (this.#regions ??= []);
    (ring[version % 32] ??= new Rectangle2()).copy(region);
    if (version > this.#lastVersion + 1) this.#firstVersion = version - 1;
    this.#lastVersion = version;
  }

  since(version: number, current: number): Rectangle2 | null {
    const ring = this.#regions;
    if (
      !ring ||
      !Number.isSafeInteger(version) ||
      version < Math.max(this.#firstVersion, current - 32) ||
      version >= current ||
      current !== this.#lastVersion
    )
      return null;
    const result = ring[(version + 1) % 32].clone();
    for (let v = version + 2; v <= current; v++) result.union(ring[v % 32]);
    return result;
  }
}
