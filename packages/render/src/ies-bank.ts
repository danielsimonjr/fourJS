import type { IesAngularTexture } from "@fourjs/scene";
import { FourError, decodeFloat16 } from "@fourjs/core";
import { srgbToLinear } from "@fourjs/math";
import { float16Words } from "./float16.js";

/** Packed angular profiles and projector RGB images, cached by texture identity and version.
 * Each native light slot has three header values: offset, polar width and azimuth height.
 */
export class IesProfileBank {
  /** Full normalized values and the slot headers at the start. */
  data = new Float32Array(24);
  /** Changes only when a different source table is uploaded. */
  version = 0;
  #maps: (IesAngularTexture | null)[] = [];
  #versions: number[] = [];
  #mask = 0;
  #lenses = new Float32Array(32);
  /** Refreshes the bank for up to eight collected positional lights. */
  update(
    maps: readonly (IesAngularTexture | null)[],
    mask = 0,
    lenses?: Float32Array,
  ): void {
    if (maps.length > 8)
      throw new RangeError("An IES bank holds eight positional lights.");
    if (
      mask === this.#mask &&
      (!mask || !lenses || lenses.every((v, i) => v === this.#lenses[i])) &&
      maps.length === this.#maps.length &&
      maps.every(
        (m, i) =>
          m === this.#maps[i] && (m?.version ?? 0) === this.#versions[i],
      )
    )
      return;
    // Headers occupy 24 scalars. Projected images add eight vec4 lenses;
    // using x/(1+x) puts lens parameters in the GL depth atlas's normalized range.
    let size = mask ? 56 : 24;
    const offsets = new Map<IesAngularTexture, number>();
    const cookies = new Set<IesAngularTexture>();
    for (const [slot, map] of maps.entries()) {
      if (!map) continue;
      const cookie = !!(mask & (1 << slot));
      if (cookie) {
        if (
          (map.format !== undefined && map.format !== "rgba8unorm") ||
          map.disposed ||
          map.data?.byteLength !== map.width * map.height * 4
        )
          throw new FourError(
            "INVALID_APPLICATION_STATE",
            "Spotlight images require live CPU-backed RGBA8 pixels.",
          );
        cookies.add(map);
      }
      if (
        !cookie &&
        (map.format !== "rgba16float" ||
          map.disposed ||
          map.data?.byteLength !== map.width * map.height * 8)
      )
        throw new FourError(
          "INVALID_APPLICATION_STATE",
          "IES spotlights require a live CPU-backed rgba16float profile.",
        );
      if (offsets.has(map)) continue;
      offsets.set(map, size);
      size += map.width * map.height * (cookie ? 3 : 1);
      if (size > 0xffffff)
        throw new RangeError("IES profile bank exceeds 24-bit addressing.");
    }
    const data = new Float32Array(size);
    if (mask && lenses)
      for (let i = 0; i < 32; i++) data[24 + i] = lenses[i] / (1 + lenses[i]);
    for (const [map, offset] of offsets) {
      if (cookies.has(map)) {
        const bytes = map.data!;
        for (let i = 0; i < map.width * map.height; i++)
          for (let c = 0; c < 3; c++) {
            const v = bytes[i * 4 + c] / 255;
            data[offset + i * 3 + c] =
              map.colorSpace === "srgb" ? srgbToLinear(v) : v;
          }
        continue;
      }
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
    this.#mask = mask;
    if (lenses) this.#lenses.set(lenses);
    this.version++;
  }
}
