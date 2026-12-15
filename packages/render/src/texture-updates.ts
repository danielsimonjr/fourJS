import { Rectangle2 } from "@fourjs/math";

/** Bounded change history. Readers never consume another backend's updates. */
export class TextureUpdates {
  // Allocate the ring only when regional uploads are requested. Full-image updates
  // retain the original allocation-free markDirty() path.
  // Revisions advance consecutively, so the revision itself indexes the ring.
  #records: Float64Array | null = null;
  #minimumVersion = 0;

  add(
    version: number,
    region: Rectangle2 | null,
    width: number,
    height: number,
  ): void {
    if (region === null) {
      this.#minimumVersion = version;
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
    const records = (this.#records ??= new Float64Array(32 * 4));
    const start = (version % 32) * 4;
    records[start] = x;
    records[start + 1] = y;
    records[start + 2] = w;
    records[start + 3] = h;
    this.#minimumVersion = Math.max(this.#minimumVersion, version - 32);
  }

  since(version: number, current: number): Rectangle2 | null {
    const records = this.#records;
    if (
      !Number.isSafeInteger(version) ||
      version < this.#minimumVersion ||
      version >= current ||
      !records
    )
      return null;
    let x = Infinity,
      y = Infinity,
      right = -Infinity,
      top = -Infinity;
    for (let revision = version + 1; revision <= current; revision++) {
      const start = (revision % 32) * 4,
        rx = records[start],
        ry = records[start + 1];
      x = Math.min(x, rx);
      y = Math.min(y, ry);
      right = Math.max(right, rx + records[start + 2]);
      top = Math.max(top, ry + records[start + 3]);
    }
    return new Rectangle2(x, y, right - x, top - y);
  }
}

/**
 * Marks the enclosing texel rectangle of component ranges in tightly packed
 * 2D data. A partial texel is included in full. An empty list requests a
 * full upload. Ranges remain caller-owned and all are checked before marking.
 */
export function markTextureUpdateRanges(
  texture: import("./texture.js").Texture,
  ranges: readonly { start: number; count: number }[],
): void {
  if (texture.dimension !== "2d" || !texture.data || texture.levels)
    throw new RangeError("Component ranges require uncompressed 2D CPU data.");
  if (ranges.length === 0) return texture.markDirty();
  const { width, height, format } = texture;
  const channels = format === "r8unorm" ? 1 : format === "rg8unorm" ? 2 : 4;
  let x = width,
    y = height,
    right = 0,
    bottom = 0;
  for (const { start, count } of ranges) {
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(count) ||
      start < 0 ||
      count < 1 ||
      start + count > width * height * channels
    )
      throw new RangeError("Invalid texture component range.");
    const first = Math.floor(start / channels),
      last = Math.floor((start + count - 1) / channels);
    const row = Math.floor(first / width),
      endRow = Math.floor(last / width);
    x = Math.min(x, row === endRow ? first % width : 0);
    right = Math.max(right, row === endRow ? (last % width) + 1 : width);
    y = Math.min(y, row);
    bottom = Math.max(bottom, endRow + 1);
  }
  texture.markDirty(new Rectangle2(x, y, right - x, bottom - y));
}
