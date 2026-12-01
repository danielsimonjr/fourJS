import { expect, it, vi } from "vitest";
import {
  AudioBufferPlayer,
  AudioFrequencyAnalyser,
} from "../src/scene-audio.js";

function fixture() {
  const voices: ReturnType<typeof voice>[] = [];
  function voice() {
    let ended: (() => void) | undefined;
    return {
      buffer: null as { duration: number } | null,
      playbackRate: { value: 1 },
      loop: false,
      loopStart: 0,
      loopEnd: 0,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      addEventListener: (_type: "ended", fn: () => void) => {
        ended = fn;
      },
      removeEventListener: () => {
        ended = undefined;
      },
      get ended() {
        return ended;
      },
    };
  }
  const ctx = {
    currentTime: 0,
    createBufferSource() {
      const v = voice();
      voices.push(v);
      return v;
    },
  };
  const output = {},
    player = new AudioBufferPlayer(ctx, { duration: 10 }, output);
  return { ctx, voices, player, output };
}
it("tracks piecewise playback, wraps loop intervals and releases one-shot sources", () => {
  const { player, ctx, voices, output } = fixture();
  player.play(1);
  const first = voices[0];
  const oldEnded = first.ended!;
  expect(first.connect).toHaveBeenCalledWith(output);
  expect(first.start).toHaveBeenCalledWith(0, 1);
  player.play(5);
  expect(voices).toHaveLength(1);
  ctx.currentTime = 2;
  player.playbackRate = 2;
  expect(player.playbackRate).toBe(2);
  ctx.currentTime = 3;
  expect(player.position).toBe(5);
  player.pause();
  expect(first.stop).toHaveBeenCalledOnce();
  expect(first.disconnect).toHaveBeenCalledOnce();
  ctx.currentTime = 7;
  expect(player.position).toBe(5);
  player.setLoop(true, 2, 4);
  player.play();
  expect(voices[1].start).toHaveBeenCalledWith(0, 3);
  oldEnded();
  expect(player.playing).toBe(true);
  ctx.currentTime = 9;
  expect(player.position).toBe(3);
  player.setLoop(false);
  expect(voices[2].loop).toBe(false);
  expect(voices[2].start).toHaveBeenCalledWith(0, 3);
  ctx.currentTime = 20;
  expect(player.position).toBe(10);
  voices[2].ended!();
  expect(player.playing).toBe(false);
  expect(player.position).toBe(0);
  player.play();
  player.stop();
  player.stop();
  expect(player.position).toBe(0);
});
it("rejects invalid settings and releases a source that fails to start", () => {
  const { ctx, player } = fixture();
  expect(() => new AudioBufferPlayer(ctx, { duration: NaN }, {})).toThrow();
  for (const x of [0, NaN, -1, Infinity])
    expect(() => {
      player.playbackRate = x;
    }).toThrow();
  for (const x of [-1, 11, NaN]) expect(() => player.play(x)).toThrow();
  for (const [start, end] of [
    [-1, 4],
    [3, 3],
    [4, 2],
    [2, 12],
    [NaN, 1],
    [1, NaN],
  ])
    expect(() => player.setLoop(true, start, end)).toThrow();
  const voice = ctx.createBufferSource();
  voice.start.mockImplementation(() => {
    throw Error("unavailable");
  });
  ctx.createBufferSource = () => voice;
  expect(() => player.play()).toThrow("unavailable");
  expect(voice.disconnect).toHaveBeenCalledOnce();
  expect(player.playing).toBe(false);
});
it("reuses the frequency spectrum and follows external FFT-size changes", () => {
  const node = {
    fftSize: 128,
    get frequencyBinCount() {
      return this.fftSize / 2;
    },
    getByteFrequencyData(x: Uint8Array) {
      x.fill(40);
      x[0] = 8;
    },
  };
  for (const size of [16, 63, 65536, NaN])
    expect(() => new AudioFrequencyAnalyser(node, size)).toThrow();
  const analyser = new AudioFrequencyAnalyser(node, 32);
  const bins = analyser.getFrequencyData();
  expect(analyser.getFrequencyData()).toBe(bins);
  expect(analyser.getAverageFrequency()).toBe(38);
  node.fftSize = 64;
  expect(analyser.getFrequencyData()).toHaveLength(32);
});

it("preserves the scheduled start across pitch and loop changes", () => {
  const { ctx, player, voices } = fixture();
  ctx.currentTime = 2;
  expect(() => player.play(0, -1)).toThrow();
  player.play(1, 3);
  ctx.currentTime = 3;
  player.detune = 1200;
  expect(player.detune).toBe(1200);
  expect(player.position).toBe(1);
  player.setLoop(true, 1, 9);
  expect(voices[1].start).toHaveBeenCalledWith(5, 1);
  expect(voices[1].playbackRate.value).toBe(2);
  ctx.currentTime = 6;
  expect(player.position).toBe(3);
  player.detune = -1200;
  ctx.currentTime = 8;
  expect(player.position).toBe(4);
  expect(() => {
    player.detune = Infinity;
  }).toThrow();
});

it("reschedules stops and keeps the deadline across loop changes", () => {
  const { player, ctx, voices } = fixture();
  expect(() => player.stop(-1)).toThrow();
  player.play();
  player.stop(2);
  ctx.currentTime = 1;
  player.stop(4);
  expect(voices[0].stop).toHaveBeenLastCalledWith(5);
  player.setLoop(true, 0, 8);
  expect(voices[1].stop).toHaveBeenLastCalledWith(5);
  ctx.currentTime = 6;
  expect(player.position).toBe(5);
  voices[1].ended!();
  expect(player.position).toBe(0);
  player.play();
  ctx.currentTime = 7;
  expect(player.position).toBe(1);
});

it("notifies once after the active voice ends and allows immediate replay", () => {
  const { player, voices } = fixture();
  const played = vi.fn(() => {
    expect(player.playing).toBe(false);
    expect(player.position).toBe(0);
    player.play();
  });
  player.onEnded = played;
  player.play();
  const interrupted = voices[0].ended!;
  player.pause();
  interrupted();
  expect(played).not.toHaveBeenCalled();
  player.play();
  player.stop(2);
  const finished = voices[1].ended!;
  finished();
  finished();
  expect(played).toHaveBeenCalledOnce();
  expect(voices[1].disconnect).toHaveBeenCalledOnce();
  expect(player.playing).toBe(true);
  player.stop();
  expect(played).toHaveBeenCalledOnce();
});

it("retains the remaining buffer seconds across pitch, loop changes and pause", () => {
  const { player, ctx, voices } = fixture();
  for (const duration of [-1, NaN, Infinity])
    expect(() => player.play(0, 0, duration)).toThrow(/duration/);
  player.play(1, 2, 6);
  expect(voices[0].start).toHaveBeenCalledWith(2, 1, 6);
  ctx.currentTime = 3;
  player.playbackRate = 2;
  ctx.currentTime = 4;
  player.setLoop(true, 2, 5);
  expect(voices[1].start).toHaveBeenCalledWith(0, 4, 3);
  ctx.currentTime = 5;
  player.pause();
  player.play();
  expect(voices[2].start).toHaveBeenCalledWith(0, 3, 1);
  ctx.currentTime = 8;
  expect(player.position).toBe(4);
  voices[2].ended!();
  player.play(0, 0, 0);
  expect(voices[3].start).toHaveBeenCalledWith(0, 0, 0);
  player.stop();
  player.play();
  expect(voices[4].start).toHaveBeenCalledWith(0, 0);
});

it("clones authored clip settings independently of a progressing or paused voice", () => {
  const { ctx, voices, output } = fixture();
  const player = new AudioBufferPlayer(ctx, { duration: 10 }, output, {
    offset: 1,
    duration: 5,
  });
  player.playbackRate = 2;
  player.detune = 1200;
  player.setLoop(true, 1, 8);
  player.play();
  ctx.currentTime = 0.5;
  expect(player.position).toBe(3);
  const alternateOutput = {};
  const copy = player.clone(alternateOutput);
  expect(copy.position).toBe(1);
  expect(copy.playing).toBe(false);
  copy.play();
  expect(voices[1].buffer).toBe(voices[0].buffer);
  expect(voices[1].connect).toHaveBeenCalledWith(alternateOutput);
  expect(voices[1].start).toHaveBeenCalledWith(0, 1, 5);
  expect(voices[1].playbackRate.value).toBe(4);
  expect([voices[1].loop, voices[1].loopStart, voices[1].loopEnd]).toEqual([
    true,
    1,
    8,
  ]);
  copy.playbackRate = 1;
  copy.stop();
  expect(copy.position).toBe(1);
  expect(player.playing).toBe(true);
  player.pause();
  const pausedCopy = player.clone();
  pausedCopy.play();
  expect(voices[2].start).toHaveBeenCalledWith(0, 1, 5);
  expect(voices[2].connect).toHaveBeenCalledWith(output);
  player.play();
  expect(voices[3].start).toHaveBeenCalledWith(0, 3, 3);
  voices[3].ended!();
  expect(player.position).toBe(1);
  player.play();
  expect(voices[4].start).toHaveBeenCalledWith(0, 1, 5);
  for (const clip of [
    { offset: 11 },
    { offset: NaN },
    { duration: -1 },
    { duration: Infinity },
  ])
    expect(
      () => new AudioBufferPlayer(ctx, { duration: 10 }, output, clip),
    ).toThrow(RangeError);
});

it("replaces buffers atomically, preserves routing and pitch, and can autoplay the new clip", () => {
  const { ctx, output, voices } = fixture();
  const player = new AudioBufferPlayer(ctx, { duration: 10 }, output, {
    offset: 2,
    duration: 1,
  });
  player.playbackRate = 2;
  player.setLoop(true, 1, 9);
  player.play();
  const old = voices[0],
    clone = player.clone();
  for (const duration of [0, NaN, 8]) {
    expect(() => player.setBuffer({ duration }, true)).toThrow(RangeError);
    expect(old.stop).not.toHaveBeenCalled();
    expect(player.playing).toBe(true);
  }
  player.setLoop(true, 1, 10);
  const next = { duration: 6 };
  player.setBuffer(next, true);
  expect(voices.at(-1)!.buffer).toBe(next);
  expect(voices.at(-1)!.loopEnd).toBe(6);
  expect(voices.at(-1)!.playbackRate.value).toBe(2);
  expect(voices.at(-1)!.start).toHaveBeenCalledWith(0, 2, 1);
  clone.play();
  expect(voices.at(-1)!.buffer).toBe(old.buffer);
  player.setBuffer({ duration: 12 });
  expect(player.playing).toBe(false);
});

it("integrates and retargets exponential playback rate glides across a delayed start and a loop edit", () => {
  const { ctx, voices, player } = fixture();
  const create = ctx.createBufferSource.bind(ctx);
  ctx.createBufferSource = () => {
    const voice = create();
    Object.assign(voice.playbackRate, {
      setValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
    });
    return voice;
  };
  player.play(0, 1);
  player.rampPlaybackRate(3, 1);
  ctx.currentTime = 2;
  const expected = 3 - 2 * Math.exp(-1) * (1 - Math.exp(-1));
  expect(player.position).toBeCloseTo(expected, 10);
  player.setLoop(true, 0, 10);
  ctx.currentTime = 2.5;
  const afterLoop = 1.5 * 3 - 2 * Math.exp(-1) * (1 - Math.exp(-1.5));
  expect(player.position).toBeCloseTo(afterLoop, 10);
  player.rampPlaybackRate(1, 0.5);
  ctx.currentTime = 3;
  const afterRetarget =
    afterLoop + 0.5 + (3 - 2 * Math.exp(-2.5) - 1) * 0.5 * (1 - Math.exp(-1));
  expect(player.position).toBeCloseTo(afterRetarget, 10);
  player.playbackRate = 2;
  ctx.currentTime = 3.2;
  expect(player.position).toBeCloseTo(afterRetarget + 0.4, 10);
  player.pause();
  expect(voices.at(-1)!.stop).toHaveBeenCalledOnce();
  player.rampPlaybackRate(3);
  expect(player.playbackRate).toBe(3);
  for (const invalid of [0, Infinity, -1, NaN])
    expect(() => player.rampPlaybackRate(2, invalid)).toThrow(RangeError);
});
it("rejects unavailable voice automation without replacing its live rate", () => {
  const { player } = fixture();
  player.play();
  expect(() => player.rampPlaybackRate(2)).toThrow(/AudioParam/);
  expect(player.playbackRate).toBe(1);
});
