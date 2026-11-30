import { expect, it } from "vitest";
import { Texture } from "@fourjs/render";
import { createCityCarSurface } from "../src/city-car-surface.js";

it.each(["sedan", "suv", "taxi"] as const)(
  "shares %s physical maps and preserves independent paint and HDR emission",
  (kind) => {
    const surface = createCityCarSurface(kind);
    const white = surface.material(0xffffff),
      blue = surface.material(0x0040ff);
    const color = white.map as Texture,
      other = blue.map as Texture,
      optics = white.metalRoughnessMap as Texture,
      glow = white.emissiveMap as Texture;
    try {
      expect(surface.material(0xffffff)).toBe(white);
      expect(optics).toBe(blue.metalRoughnessMap);
      expect(glow).toBe(blue.emissiveMap);
      expect(color).not.toBe(other);
      expect(white.emissive).toEqual([4, 4, 4]);
      expect(surface.geometry.uvs1?.length).toBe(
        surface.geometry.vertexCount * 2,
      );
      const a = color.data!,
        b = other.data!,
        physical = optics.data!,
        emissive = glow.data!;
      let glass = 0,
        paint = 0,
        head = 0,
        tail = 0,
        sign = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (physical[i + 1] === 14 && physical[i + 2] === 217) glass++;
        if (a[i] > 192 && b[i] === 0 && a[i + 2] === b[i + 2]) paint++;
        if (emissive[i + 2] > 200) head++;
        if (emissive[i] > 70 && emissive[i + 1] === 0 && emissive[i + 2] < 4)
          tail++;
        if (emissive[i] === 128 && emissive[i + 1] > 70 && emissive[i + 2] < 40)
          sign++;
      }
      for (const count of [glass, paint, head, tail])
        expect(count).toBeGreaterThan(20);
      expect(sign > 20).toBe(kind === "taxi");
    } finally {
      surface.dispose();
      surface.dispose();
    }
    for (const item of [
      surface.geometry,
      white,
      blue,
      color,
      other,
      optics,
      glow,
    ])
      expect(item.disposed).toBe(true);
    expect(() => surface.material(0xffffff)).toThrow(/disposed/);
  },
);
