import { describe, expect, it } from "vitest";
import {
  drawClip,
  markerTime,
  reorderClip,
  splitClip,
  firstTime,
  playbackFrame,
  playbackRange,
  saveClip,
  videoDuration,
} from "../../examples/editor/clip-playback.js";
import { keyed, pose } from "../../examples/editor/motion.js";
import { load, object, save } from "../../examples/editor/project.js";
import { initialSettings } from "../../examples/editor/types.js";

const take = { name: "Walk", start: 2, end: 5 };
const settings = { ...initialSettings, clips: [take], activeClip: take.name };

describe("named editor clips", () => {
  it("adds and renames a range without mutating prior revisions or reordering clips", () => {
    const added = saveClip(
      settings,
      { name: "  Jump  ", start: 5, end: 9 },
      false,
    );
    expect(added.activeClip).toBe("Jump");
    expect(settings.clips).toEqual([take]);
    const edits = saveClip(
      { ...settings, ...added, activeClip: "Walk" },
      { ...take, name: "Run", start: 1 },
      true,
    );
    expect(edits.activeClip).toBe("Run");
    expect(edits.clips.map((clip) => clip.name)).toEqual(["Run", "Jump"]);
    expect(added.clips[0]).toEqual(take);
    const scene = load(
      save({ name: "Motion", items: [], settings: { ...settings, ...edits } }),
    );
    expect(playbackRange(scene.settings!)).toEqual(edits.clips[0]);
    expect(playbackRange({ ...settings, activeClip: undefined })).toEqual({
      name: "",
      start: 0,
      end: initialSettings.duration,
    });
  });

  it("rejects invalid drafts before committing history and permits edits at capacity", () => {
    for (const patch of [
      { name: " " },
      { name: "x".repeat(129) },
      { start: -1 },
      { start: 5 },
      { end: 11 },
      { end: Number.NaN },
    ])
      expect(() => saveClip(settings, { ...take, ...patch }, true)).toThrow();
    expect(() => saveClip(settings, take, false)).toThrow(/unique/);
    const full = {
      ...settings,
      clips: [
        take,
        ...Array.from({ length: 63 }, (_, i) => ({ ...take, name: String(i) })),
      ],
    };
    expect(() => saveClip(full, { ...take, name: "More" }, false)).toThrow(
      /64/,
    );
    expect(() => saveClip(full, { ...take, name: "0" }, true)).toThrow(
      /unique/,
    );
    expect(saveClip(full, { ...take, name: "More" }, true).clips).toHaveLength(
      64,
    );
  });

  it("evaluates absolute poses across a clip and keeps script deltas positive over wraps", () => {
    const a = keyed(object("Box", [0, 0, 0]), 0);
    const b = keyed({ ...a, position: [10, 0, 0] }, 10);
    const fast = { ...settings, timeScale: 2 };
    expect(firstTime(fast)).toBe(2);
    const frames = [0, 1, 1.5, 1.75].map((seconds) =>
      playbackFrame(fast, seconds),
    );
    expect(frames.map((f) => f.elapsed)).toEqual([0, 2, 3, 3.5]);
    expect(frames.map((f) => pose(b, f.time).position[0])).toEqual([
      2, 4, 2, 2.5,
    ]);
    expect(playbackFrame(fast, 0.75, 4).time).toBe(2.5);
    expect(playbackFrame({ ...fast, loop: false }, 3, 4)).toEqual({
      time: 5,
      elapsed: 3,
      done: true,
    });
    expect(playbackFrame(fast, 0, 5).time).toBe(2);
    expect(videoDuration(fast)).toBe(1.5);
  });

  it("plays backward from the upper endpoint, holds zero speed and clamps non-looping video", () => {
    const reverse = { ...settings, timeScale: -0.5 };
    expect(firstTime(reverse)).toBe(5);
    expect(playbackFrame(reverse, 1, 3)).toEqual({
      time: 2.5,
      elapsed: 2.5,
      done: false,
    });
    expect(playbackFrame(reverse, 2, 3)).toEqual({
      time: 5,
      elapsed: 3,
      done: false,
    });
    expect(playbackFrame(reverse, 0, 2).time).toBe(5);
    expect(playbackFrame({ ...reverse, loop: false }, 10)).toEqual({
      time: 2,
      elapsed: 3,
      done: true,
    });
    expect(videoDuration(reverse)).toBe(6);
    const still = { ...settings, timeScale: 0 };
    expect(playbackFrame(still, 10, 5)).toEqual({
      time: 5,
      elapsed: 0,
      done: false,
    });
    expect(videoDuration(still)).toBe(3);
  });

  it("retains exact imported sub-millisecond boundaries and wraps fractional cycles", () => {
    const precise = {
      ...settings,
      clips: [{ ...take, start: 0.20001, end: 0.80001 }],
    };
    expect(playbackFrame(precise, 0.6).time).toBeCloseTo(0.20001, 10);
    expect(playbackFrame({ ...precise, loop: false }, 0.6).done).toBe(true);
    const track = keyed(object("Box", [0, 0, 0]), firstTime(precise), true);
    expect(track.keyframes![0].time).toBe(0.20001);
    expect(videoDuration(precise)).toBe(0.6);
    expect(videoDuration({ ...precise, timeScale: 10 })).toBe(0.06);
  });

  it("preserves full timeline playback and the video duration limit", () => {
    expect(playbackFrame(initialSettings, 12)).toEqual({
      time: 2,
      elapsed: 12,
      done: false,
    });
    expect(playbackFrame(initialSettings, 1, 4).time).toBe(5);
    expect(videoDuration({ ...initialSettings, duration: 3600 })).toBe(600);
  });
});

describe("editing clip ranges", () => {
  it("draws either way on the full timeline and retains sub-millisecond boundaries", () => {
    const end = 2.900025;
    const first = drawClip(initialSettings, end, 0.01);
    expect(first.clips).toEqual([{ name: "Clip 1", start: 0.01, end }]);
    expect(first.activeClip).toBe("Clip 1");
    const second = drawClip({ ...initialSettings, ...first }, 1, 4);
    expect(second.activeClip).toBe("Clip 2");
    expect(second.clips[0]).toBe(first.clips[0]);
    for (const [a, b] of [
      [2, 2],
      [-1, 2],
      [3, 11],
      [NaN, 2],
    ])
      expect(() => drawClip(settings, a, b)).toThrow();
  });
  it("snaps to the closest key or range and bounds free placement to the project", () => {
    const precise = { ...settings, duration: 5.001123 };
    const keys = [{ time: 2.000035 }, { time: 3.625023 }, { time: 8 }];
    expect(markerTime(precise, 2.00004, 0.05, keys)).toBe(2.000035);
    expect(markerTime(precise, 2.00001, 0.05, keys)).toBe(2);
    expect(markerTime(precise, 3.62, 0.05, keys)).toBe(3.625023);
    expect(markerTime(precise, 3.6204, 0, keys)).toBe(3.62);
    expect(markerTime(precise, -3, 0, keys)).toBe(0);
    expect(markerTime(precise, 8, 0.02, keys)).toBe(precise.duration);
    expect(() => markerTime(precise, Infinity, 0)).toThrow();
  });
  it("splits exactly in playback order without changing adjacent clips", () => {
    const before = { name: "Walk 2", start: 0, end: 3 };
    const after = { name: "Turn", start: 4, end: 7 };
    const project = { ...settings, clips: [before, take, after] };
    const time = 3.142857;
    const halves = splitClip(project, time);
    expect(halves.clips).toEqual([
      before,
      { ...take, end: time },
      { ...take, name: "Walk 3", start: time },
      after,
    ]);
    expect(halves.activeClip).toBe("Walk 3");
    expect(firstTime({ ...project, ...halves })).toBe(time);
    expect(project.clips).toEqual([before, take, after]);
    const reverse = { ...project, timeScale: -1 };
    const previous = splitClip(reverse, time);
    expect(previous.activeClip).toBe("Walk");
    expect(firstTime({ ...reverse, ...previous })).toBe(time);
    const loaded = load(
      save({ name: "Split", items: [], settings: { ...project, ...halves } }),
    );
    expect(loaded.settings?.clips).toEqual(halves.clips);
  });
  it("reorders exports independently from absolute range timing", () => {
    const split = splitClip(settings, 4);
    const project = { ...settings, ...split };
    const up = reorderClip(project, -1);
    expect(up.clips.map((c) => c.name)).toEqual(["Walk 2", "Walk"]);
    expect(firstTime({ ...project, ...up })).toBe(4);
    expect(reorderClip({ ...project, ...up }, 1)).toEqual({
      clips: split.clips,
    });
    expect(() => reorderClip(project, 1)).toThrow();
    expect(() => reorderClip(initialSettings, 1)).toThrow();
  });
  it("rejects empty cuts and full projects and avoids breaking Unicode in generated names", () => {
    for (const time of [0, 2, 5, NaN])
      expect(() => splitClip(settings, time)).toThrow();
    expect(() => splitClip(initialSettings, 1)).toThrow();
    const full = {
      ...settings,
      clips: [
        take,
        ...Array.from({ length: 63 }, (_, i) => ({ ...take, name: String(i) })),
      ],
    };
    expect(() => splitClip(full, 3)).toThrow(/64/);
    expect(() => drawClip(full, 1, 2)).toThrow(/64/);
    const text = "x".repeat(125) + "🎨";
    const named = {
      ...settings,
      clips: [{ ...take, name: text }],
      activeClip: text,
    };
    expect(splitClip(named, 3).activeClip).toBe("x".repeat(125) + " 2");
  });
});
