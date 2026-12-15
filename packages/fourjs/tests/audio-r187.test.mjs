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
  AudioBus,
  AudioFrequencyAnalyser,
  SpatialAudioPlugin,
  createAudioBufferLoader,
} from "../src/scene-audio.js";

afterEach(() => {
  AudioContext.setContext(undefined);
  vi.unstubAllGlobals();
});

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
  const expected = await new Promise((resolve, reject) =>
    new AudioLoader().load(
      "https://audio.test/tone",
      resolve,
      undefined,
      reject,
    ),
  );
  const actual = await createAudioBufferLoader({ decodeAudioData }).load(
    response,
    "tone",
  );
  expect(actual).toEqual(expected);
  expect(actual.samples).toEqual([1, 2, 3]);
  expect(bytes.byteLength).toBe(3);
});

it("routes externally controlled media nodes through replaceable filters and disconnects only bus edges", () => {
  const c = context();
  AudioContext.setContext(c);
  const listener = new AudioListener(),
    audio = new Audio(listener),
    bus = new AudioBus(c.destination);
  const media = {},
    stream = {},
    a = c.createGain(),
    b = c.createGain();
  expect(AudioContext.getContext()).toBe(bus.input.context);
  audio.setMediaElementSource(media);
  const element = c.createMediaElementSource(media);
  const release = bus.connectSource(element);
  expect(audio.source.mediaElement).toBe(element.mediaElement);
  expect(audio.source.outputs.has(audio.getOutput())).toBe(
    element.outputs.has(bus.input),
  );
  expect(audio.getOutput().outputs.has(listener.getInput())).toBe(
    bus.output.outputs.has(c.destination),
  );
  audio.disconnect();
  release();
  expect(audio.source.outputs.size).toBe(element.outputs.size);
  audio.connect();
  const again = bus.connectSource(element);
  release();
  expect(audio.source.outputs.size).toBe(element.outputs.size);
  again();
  audio.disconnect();
  audio.setMediaStreamSource(stream);
  const live = c.createMediaStreamSource(stream);
  live.connect(b);
  bus.connectSource(live);
  expect(audio.source.mediaStream).toBe(live.mediaStream);
  audio.setFilters([a, b]);
  bus.setFilters([a, b]);
  expect(audio.getFilters()).toEqual(bus.filters);
  expect(audio.source.outputs.has(a)).toBe(bus.input.outputs.has(a));
  audio.setFilter(a);
  bus.setFilters([a]);
  expect(audio.getFilter()).toBe(bus.filters[0]);
  audio.setVolume(0.6);
  bus.output.gain.setTargetAtTime(0.6, c.currentTime, 0.01);
  expect(audio.getVolume()).toBe(bus.output.gain.value);
  listener.setMasterVolume(0.4);
  bus.input.gain.setTargetAtTime(0.4, c.currentTime, 0.01);
  expect(listener.getMasterVolume()).toBe(bus.input.gain.value);
  listener.setFilter(b);
  bus.setFilters([b]);
  expect(listener.getFilter()).toBe(bus.filters[0]);
  bus.dispose();
  expect(live.outputs).toEqual(new Set([b]));
});

it("compares idle voice copies, loop and pitch controls, pause, stop and natural completion", () => {
  const c = context(),
    n = context(),
    buffer = { duration: 4 };
  AudioContext.setContext(c);
  const listener = new AudioListener(),
    audio = new Audio(listener);
  audio.setBuffer(buffer);
  audio.setPlaybackRate(1.5);
  audio.setDetune(100);
  audio.setLoop(true);
  const player = new AudioBufferPlayer(n, buffer, n.destination);
  player.playbackRate = 1.5;
  player.detune = 100;
  player.setLoop(true);
  const r = new Audio(listener);
  r.copy(audio);
  const voice = player.clone();
  expect(voice.playbackRate).toBe(r.getPlaybackRate());
  expect(voice.detune).toBe(r.getDetune());
  r.play();
  voice.play();
  expect(voice.playing).toBe(r.isPlaying);
  expect(r.getLoop()).toBe(true);
  r.pause();
  voice.pause();
  expect(voice.playing).toBe(r.isPlaying);
  r.play();
  voice.play();
  r.stop();
  voice.stop();
  expect(voice.playing).toBe(r.isPlaying);
  r.setLoop(false);
  voice.setLoop(false);
  r.play();
  voice.play();
  r.onEnded();
  n.end();
  expect(voice.playing).toBe(r.isPlaying);
  expect(voice.position).toBe(0);
});

it("routes a positive-Z emitter with the same distance, cone and gain settings", () => {
  const c = context(),
    n = context();
  AudioContext.setContext(c);
  const listener = new AudioListener(),
    r = new PositionalAudio(listener);
  r.setNodeSource(c.createGain());
  r.setRefDistance(2);
  r.setRolloffFactor(0.75);
  r.setMaxDistance(32);
  r.setDistanceModel("exponential");
  r.setDirectionalCone(30, 60, 0.2);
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
  expect(panner.refDistance).toBe(r.getRefDistance());
  expect(panner.rolloffFactor).toBe(r.getRolloffFactor());
  expect(panner.maxDistance).toBe(r.getMaxDistance());
  expect(panner.distanceModel).toBe(r.getDistanceModel());
  for (const key of ["coneInnerAngle", "coneOuterAngle", "coneOuterGain"])
    expect(panner[key]).toBe(r.getOutput()[key]);
  r.disconnect();
  expect(r.getOutput().outputs.size).toBe(0);
  r.connect();
  expect(r.getOutput().outputs.size).toBe(panner.outputs.size);
  dispose();
  r.disconnect();
  expect(r.getOutput().outputs.size).toBe(panner.outputs.size);
});
