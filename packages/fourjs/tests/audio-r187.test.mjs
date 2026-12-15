import { expect, it, vi, afterEach } from "vitest";
import {
  Audio,
  AudioAnalyser,
  AudioContext,
  AudioListener,
  AudioLoader,
  PositionalAudio,
} from "three";
import { Group } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import {
  AudioBufferPlayer,
  AudioFrequencyAnalyser,
  SpatialAudioPlugin,
  createAudioBufferLoader,
} from "../src/scene-audio.js";

afterEach(() => {
  AudioContext.setContext(undefined);
  vi.unstubAllGlobals();
});

function context() {
  const node = () => ({ connect() {}, disconnect() {} });
  const param = () => ({
    value: 0,
    linearRampToValueAtTime(v) {
      this.value = v;
    },
    setTargetAtTime(v) {
      this.value = v;
    },
  });
  const pose = () => {
    const result = node();
    for (const name of ["position", "orientation", "forward", "up"])
      for (const axis of "XYZ") result[name + axis] = param();
    return result;
  };
  const starts = [];
  return {
    currentTime: 2,
    starts,
    listener: pose(),
    createPanner: pose,
    createGain: node,
    createAnalyser: () => ({
      get frequencyBinCount() {
        return this.fftSize / 2;
      },
      getByteFrequencyData(data) {
        data.forEach((_, i) => {
          data[i] = i * 7;
        });
      },
    }),
    createBufferSource: () => ({
      ...node(),
      playbackRate: param(),
      start(...args) {
        starts.push(args);
      },
      addEventListener() {},
      removeEventListener() {},
      stop() {},
    }),
  };
}

it("preserves the context of existing audio when the default changes and matches delayed clip starts and bins", () => {
  const ref = context(),
    native = context(),
    buffer = { duration: 10 };
  AudioContext.setContext(ref);
  const listener = new AudioListener();
  const player = new AudioBufferPlayer(
    native,
    buffer,
    {},
    { offset: 1, duration: 3 },
  );
  const next = context();
  AudioContext.setContext(next);
  const second = new AudioListener();
  expect(second.context).toBe(next);
  const other = context();
  next.currentTime = other.currentTime = 9;
  const secondPlayer = new AudioBufferPlayer(
    other,
    buffer,
    {},
    { duration: 1 },
  );
  const audio = new Audio(listener).setBuffer(buffer);
  audio.offset = 1;
  audio.duration = 3;
  audio.play(0.5);
  player.play(undefined, 0.5);
  expect(ref.starts).toEqual([[2.5, 1, 3]]);
  expect(native.starts).toEqual(ref.starts);
  expect(next.starts).toEqual([]);
  const secondAudio = new Audio(second).setBuffer(buffer);
  secondAudio.duration = 1;
  secondAudio.play(0.25);
  secondPlayer.play(undefined, 0.25);
  expect(other.starts).toEqual(next.starts);
  expect(next.starts).toEqual([[9.25, 0, 1]]);
  secondAudio.stop();
  secondPlayer.stop();
  const spectrum = new AudioFrequencyAnalyser(native.createAnalyser(), 32);
  const oracle = new AudioAnalyser(audio, 32);
  expect(spectrum.getFrequencyData()).toEqual(oracle.getFrequencyData());
  expect(spectrum.getAverageFrequency()).toBe(oracle.getAverageFrequency());
  audio.stop();
  player.stop();
});

it("matches rotated listener and positive-Z panner poses in world space", () => {
  const ref = context(),
    native = context();
  AudioContext.setContext(ref);
  const listener = new AudioListener(),
    emitter = new PositionalAudio(listener);
  emitter.setNodeSource(ref.createGain());
  listener.position.set(2, -1, 3);
  listener.rotation.y = 0.7;
  emitter.position.z = 3;
  emitter.rotation.x = 0.4;
  listener.add(emitter);
  listener.updateMatrixWorld(true);
  const camera = new Group(),
    source = new Group();
  camera.add(source);
  camera.position.set(2, -1, 3);
  camera.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.7);
  source.position.z = 3;
  source.rotation.setFromAxisAngle(new Vector3(1, 0, 0), 0.4);
  const plugin = new SpatialAudioPlugin(camera, native.listener),
    panner = native.createPanner();
  plugin.attach(source, panner, "positive-z");
  plugin.update();
  for (const [a, b, fields] of [
    [native.listener, ref.listener, ["position", "forward", "up"]],
    [panner, emitter.panner, ["position", "orientation"]],
  ])
    for (const field of fields)
      for (const axis of "XYZ")
        expect(a[field + axis].value).toBeCloseTo(b[field + axis].value, 6);
});

it("gives the audio decoder a transferable copy while retaining the response", async () => {
  const bytes = Uint8Array.of(1, 2, 3).buffer;
  const decodeAudioData = async (input, done) => {
    const data = structuredClone(input, { transfer: [input] });
    const result = { samples: [...new Uint8Array(data)] };
    done?.(result);
    return result;
  };
  const response = { status: 200, arrayBuffer: async () => bytes };
  vi.stubGlobal("fetch", async () => response);
  AudioContext.setContext({ decodeAudioData });
  const expected = await new AudioLoader().loadAsync("https://audio.test/tone");
  const actual = await createAudioBufferLoader({ decodeAudioData }).load(
    response,
    "tone",
  );
  expect(actual).toEqual(expected);
  expect(actual.samples).toEqual([1, 2, 3]);
  expect(bytes.byteLength).toBe(3);
});
