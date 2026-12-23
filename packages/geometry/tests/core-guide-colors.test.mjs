import { expect, it } from "vitest";
import { axesGeometry, gridGeometry, polarGridGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches the default axis gradients and even and odd Cartesian grid palettes in r187", () => {
  for (const [native, ref] of [
    [axesGeometry(3), reference("axes")],
    ...[3, 4].map((divisions) => [
      gridGeometry({ size: 6, divisions }),
      reference(`grid ${divisions}`),
    ]),
  ]) {
    expect(native.positions).toEqual(ref.positions);
    expect(native.colors.filter((_, i) => i % 4 !== 3)).toEqual(ref.colors);
    native.dispose();
  }
});
it.each([2, 3])(
  "matches every default polar ring and spoke color with %i rings",
  (rings) => {
    const spokes = 4,
      segments = 8;
    const native = polarGridGeometry({ rings, spokes, segments });
    const colors = reference(`polar ${rings}`);
    for (let i = 0; i < native.vertexCount; i++) {
      const offset = i - spokes * 2;
      const refIndex =
        offset < 0
          ? i
          : spokes * 2 +
            (rings - 1 - Math.floor(offset / (2 * segments))) * 2 * segments +
            (offset % (2 * segments));
      expect(Array.from(native.colors.slice(i * 4, i * 4 + 3))).toEqual(
        Array.from(colors.slice(refIndex * 3, refIndex * 3 + 3)),
      );
    }
    native.dispose();
  },
);
