import { describe, expect, it } from "vitest";
import {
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
