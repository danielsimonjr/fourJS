import { Texture, type TextureSource } from "./texture.js";

/** A 2D array texture with independently versioned, sparse CPU layer uploads. */
export class ArrayTexture extends Texture {
  #firstVersion = 0;
  readonly #layers: number[] = [];

  constructor(source: Omit<TextureSource, "dimension"> & { depth: number }) {
    super({ ...source, dimension: "array" });
  }

  /** Announces an in-place edit of one complete layer in the CPU byte stream. */
  addLayerUpdate(layer: number): void {
    if (
      this.dimension !== "array" ||
      !this.data ||
      !Number.isSafeInteger(layer) ||
      layer < 0 ||
      layer >= this.depth
    )
      throw new RangeError(
        "Expected a CPU-backed array texture and an in-range layer index.",
      );
    // An intervening source replacement or full invalidation starts a fresh history.
    if (this.#firstVersion + this.#layers.length !== this.version) {
      this.#layers.length = 0;
      this.#firstVersion = this.version;
    }
    if (this.#layers.length === 32) {
      this.#layers.shift();
      this.#firstVersion++;
    }
    this.#layers.push(layer);
    this.markDirty();
  }

  /** Distinct layers changed since a reader's revision. Null requests a full upload. */
  getDirtyLayers(since: number): ReadonlyMap<number, Uint8Array> | null {
    if (
      !Number.isSafeInteger(since) ||
      since < this.#firstVersion ||
      since >= this.version ||
      this.#firstVersion + this.#layers.length !== this.version
    )
      return null;
    const data = this.data!;
    const stride = data.byteLength / this.depth;
    const changed = new Map<number, Uint8Array>();
    for (let i = since - this.#firstVersion; i < this.#layers.length; i++) {
      const layer = this.#layers[i];
      if (!changed.has(layer))
        changed.set(layer, data.subarray(layer * stride, (layer + 1) * stride));
    }
    return changed;
  }
}
