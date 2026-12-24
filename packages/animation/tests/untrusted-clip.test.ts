import { isFourError } from "@fourjs/core";
import { afterEach, describe, expect, it } from "vitest";

import {
  AnimationClip,
  AnimationMixer,
  AnimationTrack,
  createBinding,
  discreteAdapter,
  numberAdapter,
  parseAnimationClip,
  parseThreeAnimationClip,
} from "../src/index.js";
import { flattenThreeKeyframes } from "../src/three-clip.js";

function clipJson(tracks: unknown[], extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    format: "fourjs-animation",
    version: 1,
    name: "hostile",
    duration: 1,
    tracks,
    events: [],
    ...extra,
  });
}

function discreteTrack(path: string) {
  return {
    path,
    kind: "discrete",
    interpolation: "step",
    times: [0],
    values: ["polluted"],
  };
}

describe("clip files cannot reach the prototype chain", () => {
  // oxlint-disable-next-line typescript/unbound-method -- compared by identity, never called
  const originalToString = Object.prototype.toString;
  // oxlint-disable-next-line typescript/unbound-method -- compared by identity, never called
  const originalHasOwn = Object.prototype.hasOwnProperty;
  afterEach(() => {
    Object.prototype.toString = originalToString;
    Object.prototype.hasOwnProperty = originalHasOwn;
  });

  for (const path of [
    "__proto__.toString",
    "constructor.prototype.toString",
    "child.__proto__.hasOwnProperty",
    'child["constructor"].prototype.toString',
    "constructor.name",
  ]) {
    it(`refuses the track path ${path}`, () => {
      const clip = parseAnimationClip(clipJson([discreteTrack(path)]));
      const target = { child: {}, x: 0 };
      let caught: unknown;
      try {
        new AnimationMixer(target).play(clip).advance(0.5);
      } catch (error) {
        caught = error;
      }
      expect(isFourError(caught)).toBe(true);
      expect((caught as { code: string }).code).toBe(
        "INVALID_APPLICATION_STATE",
      );
      // oxlint-disable-next-line typescript/unbound-method -- compared by identity, never called
      expect(Object.prototype.toString).toBe(originalToString);
      // oxlint-disable-next-line typescript/unbound-method -- compared by identity, never called
      expect(Object.prototype.hasOwnProperty).toBe(originalHasOwn);
    });
  }

  it("refuses a direct binding through the prototype chain", () => {
    expect(() =>
      createBinding({}, "__proto__.toString", discreteAdapter),
    ).toThrow(/no animation binding may traverse/);
  });

  it("still binds ordinary nested paths", () => {
    const target = { a: { b: 1 } };
    createBinding(target, "a.b").set(2);
    expect(target.a.b).toBe(2);
  });
});

describe("clip files are bounded before they are walked", () => {
  it("refuses a deeply nested event payload with a typed error", () => {
    const depth = 200_000;
    const payload = "[".repeat(depth) + "]".repeat(depth);
    const source = clipJson([], {
      events: [],
    }).replace(
      '"events":[]',
      `"events":[{"name":"e","time":0,"payload":${payload}}]`,
    );
    let caught: unknown;
    try {
      parseAnimationClip(source);
    } catch (error) {
      caught = error;
    }
    expect(isFourError(caught)).toBe(true);
    expect((caught as { code: string }).code).toBe("UNTRUSTED_INPUT_REJECTED");
  });

  it("refuses deeply nested Three clip userData with a typed error", () => {
    const depth = 200_000;
    let caught: unknown;
    try {
      parseThreeAnimationClip({
        name: "c",
        tracks: [],
        userData: "[".repeat(depth) + "]".repeat(depth),
      });
    } catch (error) {
      caught = error;
    }
    expect(isFourError(caught)).toBe(true);
  });
});

describe("a tiny looping clip cannot stall an advance", () => {
  it("walks a bounded number of iterations and still lands on the pose", () => {
    const target = { x: 0 };
    const clip = parseAnimationClip(
      clipJson(
        [
          {
            path: "x",
            kind: "number",
            interpolation: "linear",
            times: [0, 1e-12],
            values: [0, 1],
          },
        ],
        { duration: 1e-12, events: [{ name: "tick", time: 0 }] },
      ),
    );
    let fired = 0;
    const mixer = new AnimationMixer(target).play(clip, {
      loop: Infinity,
      onEvent: () => {
        fired += 1;
      },
    });
    const started = performance.now();
    mixer.advance(1 / 60);
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(fired).toBeGreaterThan(0);
    expect(fired).toBeLessThanOrEqual(10_001);
    expect(mixer.elapsedTime).toBeCloseTo(1 / 60, 12);
    expect(target.x).toBeGreaterThanOrEqual(0);
    expect(target.x).toBeLessThanOrEqual(1);
  });

  it("fires every wrap of an ordinary looping clip", () => {
    const target = { x: 0 };
    const clip = new AnimationClip({
      name: "loop",
      duration: 1,
      events: [{ name: "tick", time: 0.5 }],
      tracks: [
        new AnimationTrack({
          path: "x",
          adapter: numberAdapter,
          times: [0, 1],
          values: [0, 1],
        }),
      ],
    });
    let fired = 0;
    const mixer = new AnimationMixer(target).play(clip, {
      loop: Infinity,
      onEvent: () => {
        fired += 1;
      },
    });
    mixer.advance(100);
    expect(fired).toBe(100);
  });
});

describe("Three key records with very long component lists", () => {
  it("flattens a list longer than the call stack can spread", () => {
    const long = new Array<number>(400_000).fill(1);
    const { times, values } = flattenThreeKeyframes(
      [{ time: 0, pos: long }],
      "pos",
    );
    expect(times).toEqual([0]);
    expect(values).toHaveLength(400_000);
  });
});
