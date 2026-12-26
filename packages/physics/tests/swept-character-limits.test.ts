/**
 * The slide budget of `SweptCharacterController` has an upper limit (§12, §79,
 * §85). The budget bounds a loop of solver shape casts in every fixed step and
 * reaches the constructor from a scene document.
 */
import { describe, expect, it } from "vitest";

import {
  MAXIMUM_MAX_SLIDES,
  SWEPT_CHARACTER_CONTROLLER_SERIALIZER,
  SweptCharacterController,
} from "../src/index.js";

const capsule = { radius: 0.4, halfHeight: 0.6 };

describe("SweptCharacterController slide budget limit", () => {
  it("accepts the limit and refuses one more", () => {
    expect(
      new SweptCharacterController({
        ...capsule,
        maxSlides: MAXIMUM_MAX_SLIDES,
      }).maxSlides,
    ).toBe(MAXIMUM_MAX_SLIDES);
    expect(
      () =>
        new SweptCharacterController({
          ...capsule,
          maxSlides: MAXIMUM_MAX_SLIDES + 1,
        }),
    ).toThrow(RangeError);
  });

  it("uses the same inclusive slide range when reading a scene", () => {
    const restore = (maxSlides: number) =>
      SWEPT_CHARACTER_CONTROLLER_SERIALIZER.deserialize(
        { ...capsule, maxSlides },
        undefined,
      );
    expect(restore(1).maxSlides).toBe(1);
    expect(restore(64).maxSlides).toBe(64);
    expect(() => restore(0)).toThrow(RangeError);
    expect(() => restore(65)).toThrow(RangeError);
  });

  it("refuses a document that asks for an unbounded slide loop", () => {
    for (const maxSlides of [1e15, Number.MAX_SAFE_INTEGER, 1e300]) {
      expect(() =>
        SWEPT_CHARACTER_CONTROLLER_SERIALIZER.deserialize(
          { ...capsule, maxSlides },
          undefined,
        ),
      ).toThrow(/maxSlides must be an integer in \[1, 64\]/);
    }
  });

  it("still reads a document inside the limit", () => {
    const restored = SWEPT_CHARACTER_CONTROLLER_SERIALIZER.deserialize(
      { ...capsule, maxSlides: 6 },
      undefined,
    );
    expect(restored.maxSlides).toBe(6);
  });
});
