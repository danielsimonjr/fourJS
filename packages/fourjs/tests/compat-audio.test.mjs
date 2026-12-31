import { afterEach, expect, it, vi } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import {
  Audio,
  AudioAnalyser,
  AudioContext,
  AudioListener,
  AudioLoader,
  PositionalAudio,
} from "../src/compat/audio.js";
import { LoadingManager } from "../src/compat/loading-manager.js";
import { Object3D } from "../src/compat/object3d.js";

const reference = recorded(new URL("./audio-r187.test.mjs", import.meta.url));
afterEach(() => {
  AudioContext.setContext(null);
  vi.unstubAllGlobals();
});

function param(value = 0) {
  const write = vi.fn((next) => {
    value = next;
  });
  return {
    set value(n) {
      value = n;
    },
    get value() {
      return value;
    },
    setValueAtTime: write,
    setTargetAtTime: write,
    linearRampToValueAtTime: write,
  };
}
function context(currentTime = 2) {
  const ctx = { currentTime, voices: [], starts: [] };
  const node = () => ({
    context: ctx,
    outputs: new Set(),
    connect(destination) {
      this.outputs.add(destination);
    },
    disconnect(destination) {
      if (!destination) this.outputs.clear();
      else if (!this.outputs.delete(destination))
        throw new Error("Unknown audio route");
    },
  });
  const pose = () => {
    const target = node();
    for (const name of ["position", "forward", "up", "orientation"])
      for (const axis of "XYZ") target[name + axis] = param();
    return target;
  };
  return Object.assign(ctx, {
    destination: node(),
    listener: pose(),
    createGain: () => ({ ...node(), gain: param(1) }),
    createPanner: () => ({
      ...pose(),
      refDistance: 1,
      maxDistance: 10000,
      rolloffFactor: 1,
      distanceModel: "inverse",
      coneInnerAngle: 360,
      coneOuterAngle: 360,
      coneOuterGain: 0,
    }),
    createMediaStreamSource: (mediaStream) => ({ ...node(), mediaStream }),
    createMediaElementSource: (mediaElement) => ({ ...node(), mediaElement }),
    createBufferSource() {
      const callbacks = new Set();
      const voice = {
        ...node(),
        playbackRate: param(1),
        start(...args) {
          ctx.starts.push(args);
        },
        stop: vi.fn(),
        addEventListener(_, cb) {
          callbacks.add(cb);
        },
        removeEventListener(_, cb) {
          callbacks.delete(cb);
        },
        finish() {
          for (const cb of callbacks) cb();
        },
      };
      ctx.voices.push(voice);
      return voice;
    },
    createAnalyser: () => ({
      ...node(),
      get frequencyBinCount() {
        return this.fftSize / 2;
      },
      getByteFrequencyData(data) {
        for (let i = 0; i < data.length; i++) data[i] = i * 7;
      },
    }),
  });
}

it("opens contexts lazily and preserves independent listener clocks on replacement", () => {
  vi.stubGlobal("AudioContext", undefined);
  vi.stubGlobal("webkitAudioContext", undefined);
  expect(() => AudioContext.getContext()).toThrow(/Web Audio/);
  const first = context();
  vi.stubGlobal(
    "webkitAudioContext",
    class {
      constructor() {
        return first;
      }
    },
  );
  const listener = new AudioListener();
  expect(listener).toBeInstanceOf(Object3D);
  expect(AudioContext.getContext()).toBe(first);
  const second = context();
  second.currentTime = 9;
  AudioContext.setContext(second);
  const other = new AudioListener();
  const buffer = { duration: 10 };
  const a = new Audio(listener),
    b = new Audio(other);
  a.offset = 1;
  a.duration = 3;
  a.setBuffer(buffer).play(0.5).play();
  expect(first.starts).toEqual([[2.5, 1, 3]]);
  b.duration = 1;
  b.setBuffer(buffer).play(0.25);
  expect(second.starts).toEqual([[9.25, 0, 1]]);
  expect(a.isPlaying).toBe(true);
  expect(b.sourceType).toBe("buffer");
  expect(a.getOutput()).toBe(a.gain);
  expect(a.gain.outputs.has(listener.getInput())).toBe(true);
  const copy = listener.setMasterVolume(0.5).clone();
  expect(copy.context).toBe(first);
  expect(copy.getMasterVolume()).toBeCloseTo(0.5);
  for (const resource of [a, b, listener, other, copy]) resource.dispose();
});

it("retains clip seconds through pause, delayed stops, replacement and stale completion callbacks", () => {
  const ctx = context(),
    listener = new AudioListener(ctx);
  const audio = new Audio(listener);
  const ended = vi.spyOn(audio, "onEnded");
  audio.setBuffer({ duration: 10 });
  audio.offset = 1;
  audio.duration = 4;
  audio.play(0.5);
  const original = audio.source;
  audio.disconnect().disconnect().connect();
  expect(original.outputs.size).toBe(1);
  ctx.currentTime = 3.5;
  audio.pause().pause().connect();
  expect(audio.isPlaying).toBe(false);
  expect(original.stop).toHaveBeenCalledOnce();
  audio.play();
  expect(ctx.starts.at(-1)).toEqual([0, 2, 3]);
  original.finish();
  expect(audio.isPlaying).toBe(true);
  audio.stop(1);
  expect(audio.source.stop).toHaveBeenCalledWith(4.5);
  expect(audio.isPlaying).toBe(true);
  audio.source.finish();
  expect(ended).toHaveBeenCalledOnce();
  expect(audio.isPlaying).toBe(false);
  audio.play();
  expect(ctx.starts.at(-1)).toEqual([0, 1, 4]);
  const before = audio.source;
  audio.autoplay = true;
  const buffer = { duration: 8 };
  audio.setBuffer(buffer);
  expect(before.stop).toHaveBeenCalledOnce();
  expect(audio.source.buffer).toBe(buffer);
  audio.stop();
  expect(audio.isPlaying).toBe(false);
  audio.offset = 2;
  audio.play();
  audio.pause();
  audio.duration = 2;
  audio.play();
  expect(ctx.starts.at(-1)).toEqual([0, 2, 2]);
  audio.dispose();
  audio.dispose();
  expect(() => audio.play()).toThrow(/disposed/);
  listener.dispose();
});

it("schedules gain and pitch, reconfigures loops and makes an independent idle copy", () => {
  const ctx = context(),
    listener = new AudioListener(ctx);
  const a = new Audio(listener).setBuffer({ duration: 10 });
  a.setDetune(1200).setPlaybackRate(0.5).setVolume(0.4);
  a.setLoopEnd(6).setLoopStart(2).setLoop(true).play();
  expect(a.source.playbackRate.value).toBe(1);
  expect(a.source).toMatchObject({ loop: true, loopStart: 2, loopEnd: 6 });
  expect(a.gain.gain.setTargetAtTime).toHaveBeenCalledWith(0.4, 2, 0.01);
  a.setPlaybackRate(1.5);
  expect(a.source.playbackRate.setTargetAtTime).toHaveBeenCalledWith(
    3,
    2,
    0.01,
  );
  a.setDetune(0);
  expect(a.getDetune()).toBe(0);
  delete a.source.playbackRate.setTargetAtTime;
  a.setPlaybackRate(0.75);
  expect(a.source.playbackRate.value).toBe(0.75);
  a.disconnect().setLoopEnd(7);
  expect(a.source.outputs.size).toBe(0);
  a.connect().setLoop(false).setLoop(true);
  const copy = a.clone();
  expect(copy.buffer).toBe(a.buffer);
  expect(copy.getVolume()).toBe(a.getVolume());
  expect(copy.getPlaybackRate()).toBe(0.75);
  expect(copy.getLoop()).toBe(true);
  expect(copy.source).toBe(null);
  expect(copy.isPlaying).toBe(false);
  copy.play();
  expect(copy.source).not.toBe(a.source);
  expect(copy.source).toMatchObject({ loop: true, loopStart: 2, loopEnd: 7 });
  a.stop().setPlaybackRate(1);
  expect(copy.isPlaying).toBe(true);
  copy.dispose();
  a.dispose();
  listener.dispose();
});

it("preserves unrelated external connections while replacing filters and media sources", () => {
  const ctx = context(),
    listener = new AudioListener(ctx);
  const master = ctx.createGain(),
    first = ctx.createGain(),
    second = ctx.createGain();
  const external = ctx.createGain();
  external.connect(master);
  listener.setFilter(master).setMasterVolume(0.5);
  expect(listener.getFilter()).toBe(master);
  expect(listener.gain.outputs.has(master)).toBe(true);
  const sound = new Audio(listener);
  sound.setNodeSource(external).setNodeSource(external).play().pause().stop();
  expect(ctx.voices).toHaveLength(0);
  expect(sound.hasPlaybackControl).toBe(false);
  expect(external.outputs.size).toBe(2);
  expect(() => sound.setFilters([first, first])).toThrow(/distinct/);
  expect(() => sound.setFilter(external)).toThrow(/itself/);
  sound.setFilters([first, second]);
  expect(sound.getFilter()).toBe(first);
  expect(sound.getFilters()).toEqual([first, second]);
  expect(first.outputs.has(second)).toBe(true);
  expect(second.outputs.has(sound.gain)).toBe(true);
  sound.setFilter(second);
  expect(first.outputs.size).toBe(0);
  sound.disconnect();
  expect(external.outputs).toEqual(new Set([master]));
  sound.connect().setFilter(null);
  expect(sound.getFilter()).toBe(null);
  const element = {},
    stream = {};
  sound.setMediaElementSource(element);
  expect(sound.source.mediaElement).toBe(element);
  expect(external.outputs).toEqual(new Set([master]));
  sound.setMediaStreamSource(stream);
  expect(sound.source.mediaStream).toBe(stream);
  expect(sound.clone().buffer).toBe(null);
  const media = sound.source;
  sound.setBuffer({ duration: 1 });
  expect(media.outputs.size).toBe(0);
  expect(sound.hasPlaybackControl).toBe(true);
  sound.dispose();
  listener.removeFilter();
  expect(listener.getFilter()).toBe(null);
  listener.dispose();
  expect(external.outputs).toEqual(new Set([master]));
});

it("uses the recorded listener frame and parented positive-Z cone in world space", () => {
  const results = reference.inOrder("rotated listener and positive-Z panner");
  const cone = reference.inOrder("routes a positive-Z emitter with the same");
  const ctx = context(),
    listener = new AudioListener(ctx);
  const sound = new PositionalAudio(listener);
  listener.position.set(2, -1, 3);
  listener.rotation.y = 0.7;
  sound.position.z = 3;
  sound.rotation.x = 0.4;
  listener.add(sound);
  sound
    .setRefDistance(2)
    .setRolloffFactor(0.75)
    .setMaxDistance(32)
    .setDistanceModel("exponential")
    .setDirectionalCone(30, 60, 0.2);
  expect(sound.getRefDistance()).toBe(2);
  expect(sound.getRolloffFactor()).toBe(0.75);
  expect(sound.getMaxDistance()).toBe(32);
  expect(sound.getDistanceModel()).toBe("exponential");
  expect(sound.getOutput()).toBe(sound.panner);
  expect(sound.panner.outputs.has(sound.gain)).toBe(true);
  expect(sound.panner.panningModel).toBe("HRTF");
  for (const key of ["coneInnerAngle", "coneOuterAngle", "coneOuterGain"])
    expect(sound.panner[key]).toBe(cone("key"));
  delete sound.panner.orientationY.linearRampToValueAtTime;
  listener.updateMatrixWorld(true);
  for (const [node, fields] of [
    [ctx.listener, ["position", "forward", "up"]],
    [sound.panner, ["position", "orientation"]],
  ])
    for (const field of fields)
      for (const axis of "XYZ")
        expect(node[field + axis].value).toBeCloseTo(results("value"), 6);
  ctx.currentTime = 2.25;
  listener.updateMatrixWorld(true);
  expect(listener.timeDelta).toBe(0.25);
  const position = sound.panner.positionX;
  expect(position.linearRampToValueAtTime).toHaveBeenLastCalledWith(
    position.value,
    2.5,
  );
  // A transform that overflows should retain the previous finite AudioParam.
  const before = position.value;
  listener.scale.x = 4;
  sound.position.x = Number.MAX_VALUE;
  listener.updateMatrixWorld(true);
  expect(position.value).toBe(before);
  const copy = sound.clone();
  expect(copy.panner).not.toBe(sound.panner);
  expect(copy.panner.coneOuterGain).toBeCloseTo(0.2);
  expect(copy.getMaxDistance()).toBe(32);
  copy.dispose();
  sound.dispose();
  listener.dispose();
});

it("writes an offline pose directly when a ramp would end at time 0", () => {
  const ctx = context(0);
  const listener = new AudioListener(ctx);
  const sound = new PositionalAudio(listener);
  listener.add(sound);
  sound.position.set(1, 0, -2);
  listener.updateMatrixWorld(true);
  expect(sound.panner.positionX.linearRampToValueAtTime).not.toHaveBeenCalled();
  expect(ctx.listener.forwardZ.linearRampToValueAtTime).not.toHaveBeenCalled();
  expect(sound.panner.positionX.value).toBeCloseTo(1);
  sound.dispose();
  listener.dispose();
});

it("taps a reusable r187 frequency spectrum without disturbing the main output", () => {
  const bins = reference.inOrder("starts delayed clips on two audio contexts");
  const ctx = context(),
    listener = new AudioListener(ctx);
  const sound = new Audio(listener);
  const tap = new AudioAnalyser(sound, 32);
  const first = tap.getFrequencyData();
  expect(first).toBe(tap.data);
  expect(first).toEqual(bins("getFrequencyData"));
  expect(tap.getAverageFrequency()).toBe(52.5);
  tap.analyser.fftSize = 64;
  expect(tap.getFrequencyData()).toHaveLength(32);
  tap.dispose();
  tap.dispose();
  expect(sound.gain.outputs).toEqual(new Set([listener.gain]));
  sound.dispose();
  listener.dispose();
});

it("validates playback, filter, panner and FFT parameters before routing", () => {
  const ctx = context(),
    listener = new AudioListener(ctx);
  const audio = new PositionalAudio(listener);
  expect(() => audio.play()).toThrow(/buffer/);
  expect(() => audio.setBuffer({ duration: 0 })).toThrow(/duration/);
  expect(() => audio.setVolume(-1)).toThrow(/Volume/);
  expect(() => audio.setDetune(Infinity)).toThrow(/detun/);
  expect(() => audio.setPlaybackRate(0)).toThrow(/rate/);
  expect(() => audio.setMaxDistance(0)).toThrow(/maximum/);
  expect(() => audio.setDistanceModel("square")).toThrow(/distance/);
  expect(() => audio.setDirectionalCone(35, 70, 2)).toThrow(/cone/);
  expect(() => audio.setFilter(context().createGain())).toThrow(/context/);
  expect(() => new AudioAnalyser(audio, 65)).toThrow(/FFT/);
  delete ctx.createMediaStreamSource;
  delete ctx.createMediaElementSource;
  expect(() => audio.setMediaStreamSource({})).toThrow(/live/);
  expect(() => audio.setMediaElementSource({})).toThrow(/live/);
  audio.setLoopStart(0).setBuffer({ duration: 1 });
  expect(() => audio.setLoopEnd(2)).toThrow(/loop/);
  expect(() => audio.play(-1)).toThrow(/delay/);
  audio.dispose();
  listener.dispose();
});

it("uses a transferable decoder copy and reports promise and callback outcomes through LoadingManager", async () => {
  const ctx = context(),
    bytes = Uint8Array.of(1, 2, 3).buffer;
  const loaderEnd = vi.fn(),
    loaderError = vi.fn();
  const manager = new LoadingManager(loaderEnd, undefined, loaderError);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => bytes,
    })),
  );
  AudioContext.setContext(ctx);
  const loader = new AudioLoader(manager);
  ctx.decodeAudioData = async (input) => {
    const data = structuredClone(input, { transfer: [input] });
    return { samples: [...new Uint8Array(data)] };
  };
  const progress = vi.fn();
  const result = await loader.loadAsync("tone", progress);
  expect(result).toEqual(reference("decoded tone"));
  expect(bytes.byteLength).toBe(3);
  expect(progress).toHaveBeenCalled();
  expect(loaderEnd).toHaveBeenCalledOnce();
  ctx.decodeAudioData = (_, resolve) => resolve({ duration: 1 });
  expect(await loader.loadAsync("alternate")).toEqual({ duration: 1 });
  ctx.decodeAudioData = () => Promise.reject(new Error("Not audio"));
  await expect(loader.loadAsync("broken")).rejects.toThrow();
  expect(loaderError).toHaveBeenCalledWith("broken");
});
