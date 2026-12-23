import { expect, it } from "vitest";
import { Group } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import {
  AudioBufferPlayer,
  AudioBus,
  AudioFrequencyAnalyser,
  SpatialAudioPlugin,
  createAudioBufferLoader,
} from "../src/scene-audio.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function context() {
  const node = () => ({
    context: ctx,
    outputs: new Set(),
    connect(dest) {
      this.outputs.add(dest);
    },
    disconnect(dest) {
      this.outputs.delete(dest);
    },
  });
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
  const ctx = {
    currentTime: 2,
    starts,

    createPanner: pose,
    createGain: () => ({ ...node(), gain: param() }),
    createMediaStreamSource: (mediaStream) => ({ ...node(), mediaStream }),
    createMediaElementSource: (mediaElement) => ({ ...node(), mediaElement }),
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
      addEventListener(type, callback) {
        if (type === "ended") ctx.end = callback;
      },
      removeEventListener() {},
      stop() {},
    }),
  };
  ctx.listener = pose();
  ctx.destination = node();
  return ctx;
}

it("starts delayed clips on two audio contexts at the r187 times and matches its frequency bins", () => {
  const r187 = recording.inOrder("starts delayed clips on two audio contexts");

  const native = context(),
    buffer = { duration: 10 };
  const player = new AudioBufferPlayer(
    native,
    buffer,
    {},
    { offset: 1, duration: 3 },
  );
  const other = context();
  other.currentTime = 9;
  const secondPlayer = new AudioBufferPlayer(
    other,
    buffer,
    {},
    { duration: 1 },
  );
  player.play(undefined, 0.5);
  expect(native.starts).toEqual([[2.5, 1, 3]]);
  expect(other.starts).toEqual([]);
  secondPlayer.play(undefined, 0.25);
  expect(other.starts).toEqual([[9.25, 0, 1]]);
  secondPlayer.stop();
  const spectrum = new AudioFrequencyAnalyser(native.createAnalyser(), 32);
  expect(spectrum.getFrequencyData()).toEqual(r187("getFrequencyData"));
  expect(spectrum.getAverageFrequency()).toBe(52.5);
  player.stop();
});

it("matches rotated listener and positive-Z panner poses in world space", () => {
  const r187 = recording.inOrder("rotated listener and positive-Z panner");

  const native = context();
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
  for (const [a, fields] of [
    [native.listener, ["position", "forward", "up"]],
    [panner, ["position", "orientation"]],
  ])
    for (const field of fields)
      for (const axis of "XYZ")
        expect(a[field + axis].value).toBeCloseTo(r187("value"), 6);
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
  const actual = await createAudioBufferLoader({ decodeAudioData }).load(
    response,
    "tone",
  );
  expect(actual).toEqual(recording("decoded tone"));
  expect(actual.samples).toEqual([1, 2, 3]);
  expect(bytes.byteLength).toBe(3);
});

it("routes externally controlled media nodes through replaceable filters and disconnects only bus edges", () => {
  const c = context();
  const bus = new AudioBus(c.destination);
  const a = c.createGain(),
    b = c.createGain();
  expect(bus.input.context).toBe(c);
  const element = c.createMediaElementSource({});
  const release = bus.connectSource(element);
  expect(element.outputs.has(bus.input)).toBe(true);
  expect(bus.output.outputs.has(c.destination)).toBe(true);
  release();
  expect(element.outputs.size).toBe(0);
  const again = bus.connectSource(element);
  release();
  expect(element.outputs.size).toBe(1);
  again();
  const live = c.createMediaStreamSource({});
  live.connect(b);
  bus.connectSource(live);
  bus.setFilters([a, b]);
  const indices = (filters) => filters.map((node) => [a, b].indexOf(node));
  expect(indices(bus.filters)).toEqual([0, 1]);
  expect(bus.input.outputs.has(a)).toBe(true);
  bus.setFilters([a]);
  expect(indices(bus.filters)).toEqual([0]);
  bus.output.gain.setTargetAtTime(0.6, c.currentTime, 0.01);
  expect(bus.output.gain.value).toBe(0.6);
  bus.input.gain.setTargetAtTime(0.4, c.currentTime, 0.01);
  expect(bus.input.gain.value).toBe(0.4);
  bus.setFilters([b]);
  expect(indices(bus.filters)).toEqual([1]);
  bus.dispose();
  expect(live.outputs).toEqual(new Set([b]));
});

it("compares idle voice copies, loop and pitch controls, pause, stop and natural completion", () => {
  const n = context(),
    buffer = { duration: 4 };
  const player = new AudioBufferPlayer(n, buffer, n.destination);
  player.playbackRate = 1.5;
  player.detune = 100;
  player.setLoop(true);
  const voice = player.clone();
  expect(voice.playbackRate).toBe(1.5);
  expect(voice.detune).toBe(100);
  voice.play();
  expect(voice.playing).toBe(true);
  voice.pause();
  expect(voice.playing).toBe(false);
  voice.play();
  voice.stop();
  expect(voice.playing).toBe(false);
  voice.setLoop(false);
  voice.play();
  n.end();
  expect(voice.playing).toBe(false);
  expect(voice.position).toBe(0);
});

it("routes a positive-Z emitter with the same distance, cone and gain settings", () => {
  const r187 = recording.inOrder("routes a positive-Z emitter with the same");

  const n = context();
  const root = new Group(),
    plugin = new SpatialAudioPlugin(root, n.listener);
  const { panner, dispose } = plugin.createPanner(
    root,
    n.destination,
    (p) =>
      Object.assign(p, {
        refDistance: 2,
        rolloffFactor: 0.75,
        maxDistance: 32,
        distanceModel: "exponential",
        coneInnerAngle: 30,
        coneOuterAngle: 60,
        coneOuterGain: 0.2,
      }),
    "positive-z",
  );
  expect(panner.refDistance).toBe(2);
  expect(panner.rolloffFactor).toBe(0.75);
  expect(panner.maxDistance).toBe(32);
  expect(panner.distanceModel).toBe("exponential");
  for (const key of ["coneInnerAngle", "coneOuterAngle", "coneOuterGain"])
    expect(panner[key]).toBe(r187("key"));
  expect(panner.outputs.size).toBe(1);
  dispose();
  expect(panner.outputs.size).toBe(0);
});
