import { expect, it } from "vitest";
import { PolarGridHelper, Color } from "three";
import { polarGridGeometry } from "../src/index.js";

it.each([0, 3, 7, 16])(
  "matches a ring-free r187 polar guide with %s spokes",
  (spokes) => {
    const radius = 3.5,
      first = [0.2, 0.3, 0.4],
      second = [0.7, 0.8, 0.9];
    const guide = polarGridGeometry({
      radius,
      rings: 0,
      spokes,
      color: first,
      alternateColor: second,
    });
    const ref = new PolarGridHelper(
      radius,
      spokes,
      0,
      12,
      new Color(...second),
      new Color(...first),
    );
    const p = ref.geometry.attributes.position.array;
    expect(guide.positions).toHaveLength(p.length);
    // The native angular origin is +X; r187 measures from +Z.
    for (let i = 0; i < p.length; i += 3) {
      expect(guide.positions[i]).toBeCloseTo(p[i + 2], 6);
      expect(guide.positions[i + 1]).toBe(p[i + 1]);
      expect(guide.positions[i + 2]).toBeCloseTo(p[i], 6);
    }
    expect(guide.colors.filter((_, i) => i % 4 !== 3)).toEqual(
      ref.geometry.attributes.color.array,
    );
    guide.dispose();
    ref.dispose();
  },
);
