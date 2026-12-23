/**
 * A Three.js channel name has a length limit. The name comes from an animation
 * file, and the channel grammar takes time quadratic in the length of a name
 * that repeats bracketed indices and then fails to match.
 */
import { describe, expect, it } from "vitest";

import {
  MAXIMUM_THREE_TRACK_PATH_LENGTH,
  parseThreeTrackPath,
} from "../src/index.js";

describe("parseThreeTrackPath length limit", () => {
  it("refuses a long hostile name at once", () => {
    const hostile = "a" + ".b[x]".repeat(200_000) + "!";
    const started = performance.now();
    expect(() => parseThreeTrackPath(hostile)).toThrow(TypeError);
    expect(() => parseThreeTrackPath(hostile)).toThrow(/the limit is 1024/);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("does not echo the long name in the error", () => {
    try {
      parseThreeTrackPath("x".repeat(100_000) + ".position");
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message.length).toBeLessThan(200);
    }
  });

  it("still reads a name at the limit", () => {
    const node = "n".repeat(
      MAXIMUM_THREE_TRACK_PATH_LENGTH - ".position".length,
    );
    expect(parseThreeTrackPath(node + ".position")).toMatchObject({
      nodeName: node,
      propertyName: "position",
    });
    expect(parseThreeTrackPath("Hips.bones[Spine].quaternion[w]")).toEqual({
      nodeName: "Hips",
      objectName: "bones",
      objectIndex: "Spine",
      propertyName: "quaternion",
      propertyIndex: "w",
    });
  });
});
