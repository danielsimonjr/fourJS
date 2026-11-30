import { textureBlockLayouts, type TextureBlockFormat } from "@fourjs/core";
import type { MaterialTexture } from "@fourjs/materials";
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
      !(this.data || this.levels) ||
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
    const dirty = this.#dirty(since),
      data = this.data;
    if (!dirty || !data) return null;

    const stride = data.byteLength / this.depth;
    const changed = new Map<number, Uint8Array>();
    for (const layer of dirty)
      changed.set(layer, data.subarray(layer * stride, (layer + 1) * stride));
    return changed;
  }

  /** Visits all authored mips of announced compressed layers, preserving independent renderer revisions. */
  visitDirtyBlocks(
    since: number,
    upload: Parameters<NonNullable<MaterialTexture["visitDirtyBlocks"]>>[1],
  ): boolean {
    const levels = this.levels,
      dirty = this.#dirty(since);
    if (!levels || !dirty) return false;
    const [, blockBytes, blockWidth, , , , , blockHeight = blockWidth] =
      textureBlockLayouts[this.format as TextureBlockFormat]!;
    for (const [mip, data] of levels.entries()) {
      const width = Math.max(1, this.width >> mip),
        height = Math.max(1, this.height >> mip),
        rowBytes = Math.ceil(width / blockWidth) * blockBytes,
        rows = Math.ceil(height / blockHeight);
      const layerBytes = rowBytes * rows;
      for (const layer of dirty)
        upload(
          mip,
          layer,
          width,
          height,
          rowBytes,
          rows,
          data.subarray(layer * layerBytes, (layer + 1) * layerBytes),
        );
    }
    return true;
  }

  #dirty(since: number): Set<number> | null {
    if (
      !Number.isSafeInteger(since) ||
      since < this.#firstVersion ||
      since >= this.version ||
      this.#firstVersion + this.#layers.length !== this.version
    )
      return null;
    return new Set(this.#layers.slice(since - this.#firstVersion));
  }
}
