import { AnimationClipGroup } from "../src/clip-group.js";
import { Group, resolveWorldTransforms } from "@fourjs/scene";
import { isFourError } from "@fourjs/core";
import {
  Vector3,
  Quaternion,
  constructionCount,
  resetConstructionCount,
} from "@fourjs/math";
import { describe, expect, it, vi } from "vitest";

import {
  AnimationClip,
  subclip,
  type AnimationEvent,
  type TrackSampleSink,
} from "../src/clip.js";
import { AnimationTrack, type AnimationTrackLike } from "../src/track.js";
import { cloneClip } from "../src/clip-tools.js";
import { optimizeClip } from "../src/optimize-clip.js";
import {
  numberAdapter,
  vector3Adapter,
  colorAdapter,
  discreteAdapter,
  quaternionAdapter,
} from "../src/values.js";

/** Asserts that `run` throws the §89 error every malformed clip reports. */
function expectInvalid(run: () => unknown): Error {
  let thrown: unknown;
  try {
    run();
  } catch (error) {
    thrown = error;
  }
  expect(isFourError(thrown)).toBe(true);
  if (!isFourError(thrown)) {
    throw new Error("unreachable");
  }
  expect(thrown.code).toBe("INVALID_APPLICATION_STATE");
  return thrown;
}

/** A scalar track ending at `endTime`. */
function scalarTrack(path: string, endTime: number): AnimationTrack<number> {
  return new AnimationTrack({
    path,
    adapter: numberAdapter,
    times: [0, endTime],
    values: [0, 100],
  });
}

/** Records the events `eventsInRange` visits, in visit order. */
function collect(
  clip: AnimationClip,
  from: number,
  to: number,
): { names: string[]; indices: number[]; count: number } {
  const names: string[] = [];
  const indices: number[] = [];
  const count = clip.eventsInRange(from, to, (event, index) => {
    names.push(event.name);
    indices.push(index);
  });
  return { names, indices, count };
}

describe("AnimationClip shape (§17)", () => {
  it("carries a name, a duration in seconds, tracks, and events", () => {
    const track = scalarTrack("opacity", 2);
    const events: readonly AnimationEvent[] = [{ time: 1, name: "footstep" }];
    const clip = new AnimationClip({ name: "walk", tracks: [track], events });

    expect(clip.name).toBe("walk");
    expect(clip.duration).toBe(2);
    expect(clip.tracks).toEqual([track]);
    expect(clip.events).toEqual(events);
  });

  it("accepts heterogeneous tracks through the erased track type", () => {
    const position = new AnimationTrack({
      path: "transform.position",
      adapter: vector3Adapter,
      times: [0, 1],
      values: [new Vector3(), new Vector3(1, 2, 3)],
    });
    const opacity = scalarTrack("opacity", 1);
    const clip = new AnimationClip({
      name: "mixed",
      tracks: [position, opacity],
    });

    const first: AnimationTrackLike = clip.tracks[0];
    expect(first.adapter.kind).toBe("vector3");
    expect(clip.tracks[1].adapter.kind).toBe("number");
  });

  it("copies its track and event arrays", () => {
    const tracks = [scalarTrack("opacity", 1)];
    const events: AnimationEvent[] = [{ time: 0.5, name: "a" }];
    const clip = new AnimationClip({ name: "clip", tracks, events });

    tracks.push(scalarTrack("visible", 1));
    events.push({ time: 0.75, name: "b" });

    expect(clip.tracks).toHaveLength(1);
    expect(clip.events).toHaveLength(1);
  });

  it("keeps name and duration writable, as §17 declares them", () => {
    const clip = new AnimationClip({ name: "clip", tracks: [] });

    clip.name = "renamed";
    clip.duration = 4;

    expect(clip.name).toBe("renamed");
    expect(clip.duration).toBe(4);
  });
});

describe("AnimationClip duration", () => {
  it("derives the natural extent from the tracks", () => {
    const clip = new AnimationClip({
      name: "clip",
      tracks: [scalarTrack("a", 1.5), scalarTrack("b", 3.25)],
    });

    expect(clip.duration).toBe(3.25);
  });

  it("includes events in the derived extent", () => {
    const clip = new AnimationClip({
      name: "clip",
      tracks: [scalarTrack("a", 1)],
      events: [{ time: 4, name: "late" }],
    });

    expect(clip.duration).toBe(4);
  });

  it("is zero for an empty clip", () => {
    expect(new AnimationClip({ name: "empty", tracks: [] }).duration).toBe(0);
  });

  it("honours an explicit duration, longer or shorter than the content", () => {
    const tracks = [scalarTrack("a", 1)];

    expect(
      new AnimationClip({ name: "c", tracks, duration: 10 }).duration,
    ).toBe(10);
    expect(
      new AnimationClip({ name: "c", tracks, duration: 0.5 }).duration,
    ).toBe(0.5);
  });

  it("rejects a negative or non-finite duration", () => {
    const error = expectInvalid(
      () => new AnimationClip({ name: "c", tracks: [], duration: -1 }),
    );
    expect(error.message).toContain("finite non-negative number of seconds");

    expectInvalid(
      () =>
        new AnimationClip({
          name: "c",
          tracks: [],
          duration: Number.POSITIVE_INFINITY,
        }),
    );
  });
});

describe("AnimationClip validation", () => {
  it("rejects an empty name", () => {
    const error = expectInvalid(
      () => new AnimationClip({ name: "", tracks: [] }),
    );

    expect(error.message).toContain("non-empty name");
  });

  it("rejects a non-finite event time", () => {
    const error = expectInvalid(
      () =>
        new AnimationClip({
          name: "c",
          tracks: [],
          events: [{ time: Number.NaN, name: "broken" }],
        }),
    );

    expect(error.message).toContain("non-finite time");
  });
});

describe("AnimationClip event ordering", () => {
  it("sorts events by time", () => {
    const clip = new AnimationClip({
      name: "c",
      tracks: [],
      events: [
        { time: 2, name: "c" },
        { time: 0, name: "a" },
        { time: 1, name: "b" },
      ],
    });

    expect(clip.events.map((event) => event.name)).toEqual(["a", "b", "c"]);
  });

  it("breaks ties by insertion order, both when sorting and when not", () => {
    const unsorted = new AnimationClip({
      name: "c",
      tracks: [],
      events: [
        { time: 1, name: "second" },
        { time: 1, name: "third" },
        { time: 0, name: "first" },
      ],
    });
    const alreadySorted = new AnimationClip({
      name: "c",
      tracks: [],
      events: [
        { time: 0, name: "first" },
        { time: 1, name: "second" },
        { time: 1, name: "third" },
      ],
    });

    expect(unsorted.events.map((event) => event.name)).toEqual([
      "first",
      "second",
      "third",
    ]);
    expect(alreadySorted.events.map((event) => event.name)).toEqual([
      "first",
      "second",
      "third",
    ]);
  });

  it("carries an optional payload through untouched", () => {
    const payload = { foot: "left" };
    const clip = new AnimationClip({
      name: "c",
      tracks: [],
      events: [{ time: 0.5, name: "footstep", payload }],
    });

    expect(clip.events[0].payload).toBe(payload);
  });
});

describe("AnimationClip.eventsInRange", () => {
  const clip = new AnimationClip({
    name: "c",
    tracks: [],
    events: [
      { time: 0, name: "zero" },
      { time: 1, name: "one" },
      { time: 1, name: "one-again" },
      { time: 2, name: "two" },
      { time: 3, name: "three" },
    ],
  });

  it("includes an event exactly at `to` and excludes one exactly at `from`", () => {
    const visited = collect(clip, 1, 2);

    expect(visited.names).toEqual(["two"]);
    expect(visited.count).toBe(1);
  });

  it("reports the index into `events` alongside each event", () => {
    const visited = collect(clip, 0.5, 1.5);

    expect(visited.names).toEqual(["one", "one-again"]);
    expect(visited.indices).toEqual([1, 2]);
  });

  it("fires every event exactly once across consecutive forward steps", () => {
    const seen: string[] = [];
    let previous = -Number.EPSILON;
    for (let step = 1; step <= 30; step += 1) {
      const next = step * 0.1;
      clip.eventsInRange(previous, next, (event) => seen.push(event.name));
      previous = next;
    }

    expect(seen).toEqual(["zero", "one", "one-again", "two", "three"]);
  });

  it("visits nothing for an empty range", () => {
    expect(collect(clip, 1, 1).count).toBe(0);
    expect(collect(clip, 0, 0).count).toBe(0);
  });

  it("visits nothing for a reversed range", () => {
    expect(collect(clip, 3, 0).count).toBe(0);
  });

  it("visits nothing when the range misses every event", () => {
    expect(collect(clip, 3, 10).count).toBe(0);
    expect(collect(clip, -10, -1).count).toBe(0);
  });

  it("visits everything when the range spans the whole clip", () => {
    const visited = collect(clip, -1, 10);

    expect(visited.count).toBe(5);
    expect(visited.names).toEqual(["zero", "one", "one-again", "two", "three"]);
  });

  it("handles a clip with no events at all", () => {
    const empty = new AnimationClip({ name: "empty", tracks: [] });

    expect(collect(empty, -1, 10).count).toBe(0);
  });
});

describe("AnimationClip.indexOfFirstEventAfter", () => {
  const clip = new AnimationClip({
    name: "c",
    tracks: [],
    events: [
      { time: 0, name: "zero" },
      { time: 1, name: "one" },
      { time: 1, name: "one-again" },
      { time: 2, name: "two" },
    ],
  });

  it("skips events at or before the given time", () => {
    expect(clip.indexOfFirstEventAfter(-1)).toBe(0);
    expect(clip.indexOfFirstEventAfter(0)).toBe(1);
    expect(clip.indexOfFirstEventAfter(0.5)).toBe(1);
    expect(clip.indexOfFirstEventAfter(1)).toBe(3);
    expect(clip.indexOfFirstEventAfter(2)).toBe(4);
    expect(clip.indexOfFirstEventAfter(99)).toBe(4);
  });

  it("returns 0 for a clip with no events", () => {
    const empty = new AnimationClip({ name: "empty", tracks: [] });

    expect(empty.indexOfFirstEventAfter(0)).toBe(0);
  });
});

describe("AnimationClip.sampleAll", () => {
  /** The mixer-shaped sink: one scratch value and one destination per track. */
  function makeSink(scratch: readonly unknown[]): {
    sink: TrackSampleSink;
    applied: { index: number; path: string; value: unknown }[];
  } {
    const applied: { index: number; path: string; value: unknown }[] = [];
    const sink: TrackSampleSink = {
      outFor(trackIndex: number): unknown {
        return scratch[trackIndex];
      },
      applySample(
        trackIndex: number,
        track: AnimationTrackLike,
        value: unknown,
      ): void {
        applied.push({ index: trackIndex, path: track.path, value });
      },
    };
    return { sink, applied };
  }

  it("samples every track in insertion order with index-stable storage", () => {
    const position = new AnimationTrack({
      path: "transform.position",
      adapter: vector3Adapter,
      times: [0, 1],
      values: [new Vector3(0, 0, 0), new Vector3(2, 4, 6)],
    });
    const opacity = new AnimationTrack({
      path: "opacity",
      adapter: numberAdapter,
      times: [0, 1],
      values: [0, 1],
    });
    const clip = new AnimationClip({
      name: "c",
      tracks: [position, opacity],
    });
    const positionScratch = new Vector3();
    const { sink, applied } = makeSink([positionScratch, 0]);

    clip.sampleAll(0.5, sink);

    expect(applied.map((entry) => entry.index)).toEqual([0, 1]);
    expect(applied.map((entry) => entry.path)).toEqual([
      "transform.position",
      "opacity",
    ]);
    // In-place kind: the sampled value *is* the scratch object.
    expect(applied[0].value).toBe(positionScratch);
    expect(positionScratch).toEqual(new Vector3(1, 2, 3));
    // By-value kind: the scratch was ignored and the number came back instead.
    expect(applied[1].value).toBe(0.5);
  });

  it("does nothing for a clip with no tracks", () => {
    const clip = new AnimationClip({ name: "empty", tracks: [] });
    const { sink, applied } = makeSink([]);

    clip.sampleAll(0.5, sink);

    expect(applied).toHaveLength(0);
  });

  it("allocates nothing across repeated evaluation (§7b)", () => {
    const position = new AnimationTrack({
      path: "transform.position",
      adapter: vector3Adapter,
      times: [0, 1, 2],
      values: [new Vector3(), new Vector3(1, 1, 1), new Vector3(2, 0, -2)],
      interpolation: "cubic",
    });
    const clip = new AnimationClip({ name: "c", tracks: [position] });
    const scratch = new Vector3();
    const sink: TrackSampleSink = {
      outFor: (): unknown => scratch,
      applySample: (): void => {
        // The mixer would write through a binding here; nothing to do.
      },
    };

    resetConstructionCount();
    for (let step = 0; step < 1000; step += 1) {
      clip.sampleAll(step * 0.002, sink);
    }

    expect(constructionCount()).toBe(0);
  });
});

describe("AnimationClip.subclip", () => {
  const sourceTrack = new AnimationTrack({
    path: "value",
    adapter: numberAdapter,
    times: [0, 1, 2, 3],
    values: [0, 4, -2, 1],
    interpolation: "cubic",
  });
  const source = new AnimationClip({
    name: "long",
    tracks: [sourceTrack],
    events: [
      { name: "before", time: 0 },
      { name: "cut", time: 0.25 },
      { name: "middle", time: 1 },
      { name: "end", time: 2.5 },
      { name: "after", time: 3 },
    ],
  });
  it("retains curved motion and events across cuts between authored keys", () => {
    const clip = subclip(source, 0.25, 2.5, "short");
    expect(clip.name).toBe("short");
    expect(clip.duration).toBe(2.25);
    expect(clip.events.map((e) => [e.name, e.time])).toEqual([
      ["cut", 0],
      ["middle", 0.75],
      ["end", 2.25],
    ]);
    const track = clip.tracks[0];
    expect(track.times).toEqual([0, 0.75, 1.75, 2.25]);
    expect(track.values[0]).toBe(sourceTrack.sample(0.25, 0));
    for (const t of [-1, 0, 0.1, 0.7, 1.4, 2.25, 3]) {
      expect(track.sample(t, 0)).toBe(
        sourceTrack.sample(Math.max(0.25, Math.min(2.5, t + 0.25)), 0),
      );
    }
    expect(source.events[1].time).toBe(0.25);
    expect(subclip(clip, 0.25, 1).tracks[0].sample(0.2, 0)).toBeCloseTo(
      sourceTrack.sample(0.7, 0),
    );
  });
  it("clones nested sampled cuts with their own keys and original cubic interpolation", () => {
    const cut = subclip(subclip(source, 0.25, 2.5), 0.25, 1.5);
    const cloned = cloneClip(cut);
    expect(cloned.tracks[0].times).not.toBe(cut.tracks[0].times);
    expect(cloned.tracks[0].values).not.toBe(cut.tracks[0].values);
    const renamed = cloned.tracks[0].clone!("other");
    expect(renamed.path).toBe("other");
    for (const time of [0, 0.3, 0.7, 1.25]) {
      expect(renamed.sample(time, 0)).toBeCloseTo(
        sourceTrack.sample(time + 0.5, 0),
      );
    }
  });
  it("captures a single pose and rejects invalid ranges", () => {
    const still = subclip(source, 1, 1);
    expect(still.name).toBe(source.name);
    expect(still.tracks[0].times).toEqual([0]);
    expect(still.tracks[0].sample(2, 0)).toBe(4);
    for (const [a, b] of [
      [-1, 1],
      [2, 1],
      [0, 4],
      [NaN, 1],
      [0, Infinity],
    ])
      expectInvalid(() => subclip(source, a, b));
  });
});

describe("optimized clip playback", () => {
  it("removes only redundant keys and preserves source playback and events", () => {
    const tracks = (["linear", "step"] as const).map(
      (interpolation) =>
        new AnimationTrack({
          path: "position",
          adapter: vector3Adapter,
          interpolation,
          times: [0, 1, 2, 3, 4, 5],
          values: [0, 1, 1, 1, 2, 2].map((x) => new Vector3(x, x, 0)),
        }),
    );
    const clip = new AnimationClip({
      name: "hold",
      tracks,
      duration: 7,
      events: [{ name: "middle", time: 2 }],
    });
    const result = optimizeClip(clip);
    expect(result.tracks.map((t) => t.times)).toEqual([
      [0, 1, 3, 4, 5],
      [0, 1, 4, 5],
    ]);
    expect(result.duration).toBe(7);
    expect(result.events).toEqual(clip.events);
    expect(tracks[0].keyframeCount).toBe(6);
    for (let t = -1; t < 8; t += 0.125)
      result.tracks.forEach((track, i) =>
        expect(track.sample(t, new Vector3())).toEqual(
          tracks[i].sample(t, new Vector3()),
        ),
      );
  });
  it("retains cubic interpolation, custom samples and short tracks", () => {
    const basic = scalarTrack("x", 1);
    const cubic = new AnimationTrack({
      path: "x",
      adapter: numberAdapter,
      times: [0, 1, 2],
      values: [1, 1, 1],
      interpolation: "cubic",
    });
    const source = new AnimationClip({ name: "mixed", tracks: [basic, cubic] });
    const sampled = subclip(source, 0, 1, "trimmed").tracks[0];
    const clip = new AnimationClip({
      name: "combined",
      tracks: [basic, cubic, sampled],
    });
    optimizeClip(clip).tracks.forEach((track, i) =>
      expect(track).toBe(clip.tracks[i]),
    );
  });
});

it("optimizes color components and discrete identity while preserving nonunit rotation keys", () => {
  const payload = { id: 1 };
  const times = [0, 1, 2, 3];
  const discrete = new AnimationTrack({
    path: "tag",
    adapter: discreteAdapter,
    times,
    values: [payload, payload, { id: 1 }, null],
  });
  const color = new AnimationTrack({
    path: "color",
    adapter: colorAdapter,
    times,
    values: [
      [1, 0, 0, 1],
      [1, 0, 0, 1],
      [1, 0, 0, 1],
      [1, 1, 0, 1],
    ],
  });
  const nonunit = new AnimationTrack({
    path: "rotation",
    adapter: quaternionAdapter,
    times,
    values: times.map(() => new Quaternion(0, 0, 0, 2)),
  });
  const unchanged = new AnimationTrack({
    path: "x",
    adapter: numberAdapter,
    times,
    values: [0, 1, 2, 3],
  });
  const result = optimizeClip(
    new AnimationClip({
      name: "authored",
      tracks: [discrete, color, nonunit, unchanged],
    }),
  );
  expect(result.tracks.map((track) => track.times)).toEqual([
    [0, 2, 3],
    [0, 2, 3],
    times,
    times,
  ]);
  expect(result.tracks[0].sample(2, undefined)).toBe(discrete.values[2]);
  expect(result.tracks[3]).toBe(unchanged);
});
describe("shared animation clip sampling", () => {
  it("evaluates each channel once per pose and writes existing transforms in place", () => {
    const track = new AnimationTrack({
      path: "transform.position",
      adapter: vector3Adapter,
      times: [0, 1],
      values: [new Vector3(), new Vector3(2, 4, 8)],
    });
    const evaluate = vi.spyOn(track, "sample");
    const clip = new AnimationClip({ name: "shared", tracks: [track] });
    const a = { transform: { position: new Vector3() } },
      b = { transform: { position: new Vector3() } };
    const before = b.transform.position;
    const group = new AnimationClipGroup(clip, a, b, b);
    group.sample(0.5);
    expect(group.size).toBe(2);
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(before.toArray()).toEqual([1, 2, 4]);
    expect(b.transform.position).toBe(before);
    group.remove(a).sample(0.75);
    expect(a.transform.position.x).toBe(1);
    expect(b.transform.position.x).toBe(1.5);
    expect(() => group.add(a, { transform: { position: 3 } })).toThrow();
    expect(group.size).toBe(1);
    group.remove(b).sample(1);
    expect(evaluate).toHaveBeenCalledTimes(2);
  });
  it("applies membership changes on the next sample and recovers from a throwing setter", () => {
    const clip = new AnimationClip({
      name: "state",
      tracks: [scalarTrack("value", 1)],
    });
    const later = { value: 0 };
    const group = new AnimationClipGroup(clip);
    let recurse = true;
    const active = {
      get value() {
        return 0;
      },
      set value(_v: number) {
        group.remove(later);
        if (recurse) group.sample(0);
      },
    };
    group.add(active, later);
    expect(() => group.sample(0.5)).toThrow(/reenter/);
    recurse = false;
    group.add(later).sample(0.5);
    expect(later.value).toBe(50);
    group.sample(1);
    expect(later.value).toBe(50);
  });
});

it("shares clip-local motion across independent node hierarchies", () => {
  const root = new Group(),
    left = new Group(),
    right = new Group(),
    a = new Group(),
    b = new Group();
  left.transform.position.x = 10;
  right.transform.scale.x = 2;
  root.add(left, right);
  left.add(a);
  right.add(b);
  const track = new AnimationTrack({
    path: "transform.position",
    adapter: vector3Adapter,
    times: [0, 1],
    values: [new Vector3(), new Vector3(4, 0, 0)],
  });
  const group = new AnimationClipGroup(
    new AnimationClip({ name: "stride", tracks: [track] }),
    a,
    b,
  );
  group.sample(0.5);
  resolveWorldTransforms(root);
  expect([
    a.transform.worldMatrix.elements[12],
    b.transform.worldMatrix.elements[12],
  ]).toEqual([12, 4]);
});
