import { expect, it } from "vitest";
import { fitTextureUv, StandardMaterial } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

it("centers cropped and contained images on landscape and portrait surfaces", () => {
  for (const [ratio, mode, u, v] of [
    [1, "cover", 0.5, 1],
    [1, "contain", 1, 2],
    [4, "cover", 1, 0.5],
    [4, "contain", 2, 1],
    [2, "cover", 1, 1],
    [2, "contain", 1, 1],
    [1, "fill", 1, 1],
  ] as const) {
    const transform = fitTextureUv({ width: 8, height: 4 }, ratio, mode);
    const material = new StandardMaterial({
      textureTransforms: { map: transform },
    });
    try {
      expect(transform).toEqual({
        repeat: [u, v],
        offset: [(1 - u) / 2, (1 - v) / 2],
      });
      if (u === 1 && v === 1) expect(material.textureTransformRows).toBeNull();
      else
        expect(Array.from(material.textureTransformRows!.slice(0, 8))).toEqual([
          u - 1,
          -0,
          (1 - u) / 2,
          0,
          0,
          v - 1,
          (1 - v) / 2,
          0,
        ]);
    } finally {
      material.dispose();
    }
  }
});

it("rejects unusable fits before a transform is installed", () => {
  for (const [width, height, aspect] of [
    [0, 2, 1],
    [1, -1, 1],
    [1, 1, NaN],
    [Infinity, 1, 1],
    [1, 1, 0],
    [1, Number.MIN_VALUE, 1],
  ]) {
    expect(() => fitTextureUv({ width, height }, aspect, "cover")).toThrow(
      RangeError,
    );
  }
  expect(() =>
    fitTextureUv({ width: 1, height: 1 }, 1, "other" as "cover"),
  ).toThrow(RangeError);
});

it("matches r187 fitting before image load and after landscape and portrait images arrive", () => {
  for (const { image, aspect, mode, repeat, offset } of recorded(
    import.meta.url,
  )("transforms")) {
    const actual = fitTextureUv(image, aspect, mode);
    actual.repeat!.forEach((value, i) =>
      expect(value).toBeCloseTo(repeat[i], 10),
    );
    actual.offset!.forEach((value, i) =>
      expect(value).toBeCloseTo(offset[i], 10),
    );
  }
});
