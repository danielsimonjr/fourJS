/**
 * A Three.js channel name has a length limit. The name comes from an animation
 * file, and the channel grammar takes time quadratic in the length of a name
 * that repeats bracketed indices and then fails to match.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  MAXIMUM_THREE_TRACK_PATH_LENGTH,
  parseThreeTrackPath,
  parseThreeAnimationClip,
} from "../src/index.js";

describe("parseThreeTrackPath length limit", () => {
  it("refuses a long hostile name at once", () => {
    const hostile = "a" + ".b[x]".repeat(200_000) + "!";
    expect(() => parseThreeTrackPath(hostile)).toThrow(TypeError);
    expect(() => parseThreeTrackPath(hostile)).toThrow(/the limit is 1024/);
  }, 180_000);

  it("does not echo the long name in the error", () => {
    try {
      parseThreeTrackPath("x".repeat(100_000) + ".position");
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message.length).toBeLessThan(200);
    }
  });

  it("counts UTF-16 units including namespace and suffix in imported channels", () => {
    const suffix = ":Hand.position";
    const prefix = "😀".repeat(
      (MAXIMUM_THREE_TRACK_PATH_LENGTH - suffix.length) / 2,
    );
    const name = prefix + suffix;
    const clip = (channel: string) =>
      parseThreeAnimationClip({
        name: "wave",
        tracks: [
          {
            name: channel,
            type: "vector",
            times: [0, 1],
            values: [0, 0, 0, 1, 2, 3],
          },
        ],
      });
    expect(name.length).toBe(1024);
    expect(clip(name).tracks).toHaveLength(1);
    expect(() => clip("x" + name)).toThrow(/1025 characters long/);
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

// Scan only recorded channel names. Other names (clips, nodes, materials)
// do not go through the Three.js channel grammar.
it("accepts the track paths in the recorded r187 clip corpus", () => {
  const directory = new URL("./recorded/", import.meta.url);
  const names: string[] = [];
  function visit(value: unknown): void {
    if (!value || typeof value !== "object") return;
    if ("tracks" in value && Array.isArray(value.tracks)) {
      for (const track of value.tracks as unknown[]) {
        if (
          track &&
          typeof track === "object" &&
          "name" in track &&
          typeof track.name === "string"
        )
          names.push(track.name);
      }
    }
    for (const child of Object.values(value)) visit(child);
  }
  for (const file of readdirSync(directory)) {
    if (!file.endsWith(".test.json")) continue;
    const recording = JSON.parse(
      readFileSync(new URL(file, directory), "utf8"),
    ) as { source: string; values: unknown };
    if (recording.source === "three 0.187.0") visit(recording.values);
  }
  expect(names.length).toBeGreaterThanOrEqual(59);
  for (const name of new Set(names)) {
    expect(name.length).toBeLessThanOrEqual(MAXIMUM_THREE_TRACK_PATH_LENGTH);
    expect(parseThreeTrackPath(name).propertyName).toBeTruthy();
  }
});
