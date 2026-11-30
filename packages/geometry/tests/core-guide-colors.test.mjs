import { expect, it } from "vitest";
import { AxesHelper, GridHelper, PolarGridHelper } from "three";
import { axesGeometry, gridGeometry, polarGridGeometry } from "../src/index.js";

it("matches the default axis gradients and even and odd Cartesian grid palettes in r187", () => {
  for (const [native, ref] of [
    [axesGeometry(3), new AxesHelper(3)],
    ...[3, 4].map((divisions) => [
      gridGeometry({ size: 6, divisions }),
      new GridHelper(6, divisions),
    ]),
  ]) {
    expect(native.positions).toEqual(ref.geometry.attributes.position.array);
    expect(native.colors.filter((_, i) => i % 4 !== 3)).toEqual(
      ref.geometry.attributes.color.array,
    );
    native.dispose();
    ref.dispose();
  }
});
it.each([2, 3])(
  "matches every default polar ring and spoke color with %i rings",
  (rings) => {
    const spokes = 4,
      segments = 8;
    const native = polarGridGeometry({ rings, spokes, segments });
    const ref = new PolarGridHelper(10, spokes, rings, segments);
    const attr = ref.geometry.attributes.color;
    for (let i = 0; i < native.vertexCount; i++) {
      const offset = i - spokes * 2;
      const refIndex =
        offset < 0
          ? i
          : spokes * 2 +
            (rings - 1 - Math.floor(offset / (2 * segments))) * 2 * segments +
            (offset % (2 * segments));
      expect(Array.from(native.colors.slice(i * 4, i * 4 + 3))).toEqual(
        Array.from(attr.array.slice(refIndex * 3, refIndex * 3 + 3)),
      );
    }
    native.dispose();
    ref.dispose();
  },
);
