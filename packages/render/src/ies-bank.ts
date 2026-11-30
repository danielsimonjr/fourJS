import type { IesAngularTexture } from "@fourjs/scene";
import { FourError, decodeFloat16 } from "@fourjs/core";
import { float16Words } from "./float16.js";

/** Packed full-resolution angular profiles, cached by texture identity and version.
 * Each native light slot has three header values: offset, polar width and azimuth height.
 */
export class IesProfileBank {
  /** Full normalized values and the slot headers at the start. */
  data = new Float32Array(24);
  /** Changes only when a different source table is uploaded. */
  version = 0;
  #maps: (IesAngularTexture | null)[] = [];
  #versions: number[] = [];
  /** Refreshes the bank for up to eight collected positional lights. */
  update(maps: readonly (IesAngularTexture | null)[]): void {
    if (maps.length > 8)
      throw new RangeError("An IES bank holds eight positional lights.");
    if (
      maps.length === this.#maps.length &&
      maps.every(
        (m, i) =>
          m === this.#maps[i] && (m?.version ?? 0) === this.#versions[i],
      )
    )
      return;
    let size = 24;
    const offsets = new Map<IesAngularTexture, number>();
    for (const map of maps) {
      if (!map || offsets.has(map)) continue;
      if (
        map.format !== "rgba16float" ||
        map.disposed ||
        map.data?.byteLength !== map.width * map.height * 8
      )
        throw new FourError(
          "INVALID_APPLICATION_STATE",
          "IES spotlights require a live CPU-backed rgba16float profile.",
        );
      offsets.set(map, size);
      size += map.width * map.height;
      if (size > 0xffffff)
        throw new RangeError("IES profile bank exceeds 24-bit addressing.");
    }
    const data = new Float32Array(size);
    for (const [map, offset] of offsets) {
      const words = float16Words(map.data as Uint8Array);
      for (let i = 0; i < map.width * map.height; i++)
        data[offset + i] = decodeFloat16(words[i * 4]);
    }
    maps.forEach((map, i) => {
      if (map)
        data.set([offsets.get(map) as number, map.width, map.height], i * 3);
    });
    this.data = data;
    this.#maps = [...maps];
    this.#versions = maps.map((m) => m?.version ?? 0);
    this.version++;
  }
}
