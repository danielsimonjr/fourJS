import { expect, it } from "vitest";
import { polarGridGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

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
    const { position: p, color } = reference(`${spokes} spokes`);
    expect(guide.positions).toHaveLength(p.length);
    // The native angular origin is +X; r187 measures from +Z.
    for (let i = 0; i < p.length; i += 3) {
      expect(guide.positions[i]).toBeCloseTo(p[i + 2], 6);
      expect(guide.positions[i + 1]).toBe(p[i + 1]);
      expect(guide.positions[i + 2]).toBeCloseTo(p[i], 6);
    }
    expect(guide.colors.filter((_, i) => i % 4 !== 3)).toEqual(color);
    guide.dispose();
  },
);
