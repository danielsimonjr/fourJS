import {
  Audio as ReferenceAudio,
  PositionalAudio,
  Group as ReferenceGroup,
  AudioListener,
  AudioContext as ReferenceContext,
  AudioAnalyser,
} from "three";
import { AssetManager } from "@fourjs/assets";
import { Group } from "@fourjs/scene";
import {
  AudioBufferPlayer,
  createAudioBufferLoader,
  AudioBus,
  AudioFrequencyAnalyser,
  SpatialAudioPlugin,
} from "fourJS/scene/audio";

/** Renders the same mono buffer at two world positions into a stereo OfflineAudioContext. */
async function renderSide(x: number): Promise<number[]> {
  const audio = new OfflineAudioContext(2, 2048, 48000);
  const plugin = new SpatialAudioPlugin(new Group(), audio.listener);
  const node = new Group();
  node.transform.position.set(x, 0, 0);
  const panner = audio.createPanner();
  panner.panningModel = "equalpower";
  plugin.attach(node, panner);
  plugin.update();
  const buffer = audio.createBuffer(1, 2048, 48000);
  buffer.getChannelData(0).fill(0.25);
  const voice = audio.createBufferSource();
  voice.buffer = buffer;
  voice.connect(panner).connect(audio.destination);
  voice.start();
  const output = await audio.startRendering();
  return [0, 1].map((channel) =>
    output.getChannelData(channel).reduce((sum, x) => sum + x * x, 0),
  );
}

declare global {
  interface Window {
    spatialAudioSides: () => Promise<number[][]>;
  }
}
window.spatialAudioSides = () => Promise.all([renderSide(-1), renderSide(1)]);

async function audioBufferProbe() {
  const hz = 8192,
    context = new OfflineAudioContext(1, 1536, hz),
    buffer = context.createBuffer(1, 2048, hz);
  const ramp = buffer.getChannelData(0);
  for (let i = 0; i < ramp.length; i++) ramp[i] = i / 2048;
  const player = new AudioBufferPlayer(context, buffer, context.destination);
  player.play();
  const changes = [
    context.suspend(256 / hz).then(() => {
      player.pause();
      return context.resume();
    }),
    context.suspend(512 / hz).then(() => {
      player.playbackRate = 2;
      player.play();
      return context.resume();
    }),
    context.suspend(768 / hz).then(() => {
      player.setLoop(true, 512 / hz, 1024 / hz);
      return context.resume();
    }),
    context.suspend(1280 / hz).then(() => {
      player.stop();
      return context.resume();
    }),
  ];
  const [rendered] = await Promise.all([context.startRendering(), ...changes]);
  const samples = [64, 320, 576, 800, 960, 1152, 1344].map(
    (i) => rendered.getChannelData(0)[i] * 2048,
  );
  const analysis = new OfflineAudioContext(1, 4096, hz),
    tone = analysis.createBuffer(1, 4096, hz);
  const data = tone.getChannelData(0);
  for (let i = 0; i < data.length; i++)
    data[i] = 0.5 * Math.sin((2 * Math.PI * 512 * i) / hz);
  const node = analysis.createAnalyser();
  node.smoothingTimeConstant = 0;
  node.maxDecibels = 0;
  node.connect(analysis.destination);
  const analyser = new AudioFrequencyAnalyser(node, 256);
  const tonePlayer = new AudioBufferPlayer(analysis, tone, node);
  tonePlayer.play();
  let peak = -1,
    average = 0;
  const atTone = analysis.suspend(2048 / hz).then(() => {
    const bins = analyser.getFrequencyData();
    peak = bins.indexOf(Math.max(...bins));
    average = analyser.getAverageFrequency();
    return analysis.resume();
  });
  await Promise.all([analysis.startRendering(), atTone]);
  return { samples, peak, average };
}
declare global {
  interface Window {
    audioBufferProbe: typeof audioBufferProbe;
  }
}
window.audioBufferProbe = audioBufferProbe;

/** Renders a delayed detuned ramp through a directional cone and replaceable listener filters. */
async function renderCone(z: number) {
  const hz = 8192;
  const audio = new OfflineAudioContext(1, 1024, hz);
  const spatial = new SpatialAudioPlugin(new Group(), audio.listener);
  const emitter = new Group();
  emitter.transform.position.z = z;
  const listener = new AudioBus(audio.destination);
  const filter = audio.createGain();
  filter.gain.value = 0.25;
  listener.setFilters([filter]);
  listener.output.gain.value = 0.5;
  const source = spatial.createPanner(emitter, listener.input, (panner) => {
    panner.panningModel = "equalpower";
    panner.coneInnerAngle = 30;
    panner.coneOuterAngle = 60;
    panner.coneOuterGain = 0;
    panner.rolloffFactor = 0;
  });
  spatial.update();
  const buffer = audio.createBuffer(1, 2048, hz);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = i / 2048;
  const player = new AudioBufferPlayer(audio, buffer, source.panner);
  player.detune = 1200;
  player.play(0, 128 / hz);
  const change = audio.suspend(512 / hz).then(() => {
    listener.setFilters([]);
    return audio.resume();
  });
  const [rendered] = await Promise.all([audio.startRendering(), change]);
  source.dispose();
  source.dispose();
  listener.dispose();
  listener.dispose();
  return [64, 256, 640].map((i) => rendered.getChannelData(0)[i]);
}
declare global {
  interface Window {
    renderAudioCone: typeof renderCone;
  }
}
window.renderAudioCone = renderCone;

/** Decodes a PCM WAV through the asset manager and renders a clock-scheduled stop. */
async function decodeAudioProbe() {
  const hz = 8192,
    frames = 8;
  const contents = new ArrayBuffer(44 + frames * 2);
  const view = new DataView(contents);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++)
      view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, contents.byteLength - 8, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, hz, true);
  view.setUint32(28, hz * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++) view.setInt16(44 + i * 2, 8192, true);
  const url =
    "data:audio/wav;base64," +
    btoa(String.fromCharCode(...new Uint8Array(contents)));
  const audio = new OfflineAudioContext(1, 512, hz);
  const assets = new AssetManager(),
    loader = createAudioBufferLoader(audio);
  const [first, second] = await Promise.all([
    assets.load(url, loader),
    assets.load(url, loader),
  ]);
  const player = new AudioBufferPlayer(audio, first, audio.destination);
  player.setLoop(true);
  player.play(0, 128 / hz);
  player.stop(384 / hz);
  const output = (await audio.startRendering()).getChannelData(0);
  const result = {
    cached: first === second,
    channels: first.numberOfChannels,
    frames: first.length,
    samples: [64, 200, 320, 448].map((i) => output[i]),
  };
  assets.release(url, loader);
  assets.release(url, loader);
  return result;
}
declare global {
  interface Window {
    decodeAudioProbe: typeof decodeAudioProbe;
  }
}
window.decodeAudioProbe = decodeAudioProbe;

async function rateGlideReference() {
  const hz = 8192;
  async function render(reference: boolean) {
    const ctx = new OfflineAudioContext(1, 1024, hz);
    const buffer = ctx.createBuffer(1, 2048, hz);
    const values = buffer.getChannelData(0);
    for (let i = 0; i < values.length; i++) values[i] = Math.sin(i / 37) * 0.5;
    let glide: (rate: number) => void;
    if (reference) {
      const player = new ReferenceAudio({
        context: ctx,
        getInput: () => ctx.destination,
      } as unknown as AudioListener);
      player.setBuffer(buffer);
      player.play();
      glide = (rate) => {
        player.setPlaybackRate(rate);
      };
    } else {
      const player = new AudioBufferPlayer(ctx, buffer, ctx.destination);
      player.play();
      glide = (rate) => {
        player.rampPlaybackRate(rate);
      };
    }
    const change = ctx.suspend(256 / hz).then(() => {
      glide(2);
      return ctx.resume();
    });
    const [out] = await Promise.all([ctx.startRendering(), change]);
    return out.getChannelData(0);
  }
  const [a, b] = await Promise.all([render(false), render(true)]);
  let error = 0;
  for (let i = 0; i < a.length; i++)
    error = Math.max(error, Math.abs(a[i] - b[i]));
  return { error, sample: a[768] };
}
declare global {
  interface Window {
    rateGlideReference: typeof rateGlideReference;
  }
}
window.rateGlideReference = rateGlideReference;

async function boundedAudioReference() {
  const hz = 8192;
  async function render(reference: boolean, loop: boolean) {
    const ctx = new OfflineAudioContext(1, 1536, hz);
    const buffer = ctx.createBuffer(1, 1024, hz);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (i + 1) / 1024;
    const offset = 192 / hz,
      delay = 128 / hz,
      duration = 384 / hz;
    if (reference) {
      const player = new ReferenceAudio({
        context: ctx,
        getInput: () => ctx.destination,
      } as unknown as AudioListener);
      player.setBuffer(buffer);
      player.offset = offset;
      player.duration = duration;
      player.setLoop(loop);
      player.setLoopStart(128 / hz);
      player.setLoopEnd(384 / hz);
      player.play(delay);
    } else {
      const player = new AudioBufferPlayer(ctx, buffer, ctx.destination);
      player.setLoop(loop, 128 / hz, 384 / hz);
      player.play(offset, delay, duration);
    }
    return (await ctx.startRendering()).getChannelData(0);
  }
  return Promise.all(
    [false, true].map(async (loop) => {
      const [a, b] = await Promise.all([
        render(false, loop),
        render(true, loop),
      ]);
      let error = 0;
      for (let i = 0; i < a.length; i++)
        error = Math.max(error, Math.abs(a[i] - b[i]));
      return [error, a[127], a[128], a[511], a[512]];
    }),
  );
}
declare global {
  interface Window {
    boundedAudioReference: typeof boundedAudioReference;
  }
}
window.boundedAudioReference = boundedAudioReference;

/** Compare a +Z cone on a rotating parent at the same Web Audio sample positions. */
async function directionalConeReference() {
  async function render(reference: boolean, angle: number) {
    const ctx = new OfflineAudioContext(1, 512, 8192);
    const buffer = ctx.createBuffer(1, 512, 8192);
    buffer.getChannelData(0).fill(0.5);
    const configure = (panner: PannerNode) => {
      panner.panningModel = "equalpower";
      panner.coneInnerAngle = 30;
      panner.coneOuterAngle = 60;
      panner.coneOuterGain = 0;
      panner.rolloffFactor = 0;
    };
    if (reference) {
      const source = new PositionalAudio({
        context: ctx,
        getInput: () => ctx.destination,
        timeDelta: 0,
      } as unknown as AudioListener);
      const parent = new ReferenceGroup();
      parent.add(source);
      parent.position.z = -2;
      parent.rotation.y = angle;
      configure(source.panner);
      source.setBuffer(buffer).play();
      parent.updateMatrixWorld(true);
    } else {
      const plugin = new SpatialAudioPlugin(new Group(), ctx.listener),
        parent = new Group(),
        source = new Group();
      parent.add(source);
      parent.position.z = -2;
      parent.rotation.set(0, Math.sin(angle / 2), 0, Math.cos(angle / 2));
      const handle = plugin.createPanner(
        source,
        ctx.destination,
        configure,
        "positive-z",
      );
      plugin.update();
      new AudioBufferPlayer(ctx, buffer, handle.panner).play();
    }
    return (await ctx.startRendering()).getChannelData(0)[256];
  }
  return Promise.all(
    [0, Math.PI / 8, Math.PI].map(async (a) => [
      await render(false, a),
      await render(true, a),
    ]),
  );
}
declare global {
  interface Window {
    directionalConeReference: typeof directionalConeReference;
  }
}
window.directionalConeReference = directionalConeReference;

/** Sweeps a playing source across the listener using the same two audio-clock endpoints. */
async function movingPoseReference() {
  async function render(reference: boolean) {
    const ctx = new OfflineAudioContext(2, 2048, 8192);
    const buffer = ctx.createBuffer(1, 2048, 8192);
    buffer.getChannelData(0).fill(0.5);
    const duration = 0.125;
    if (reference) {
      const listener = {
        context: ctx,
        getInput: () => ctx.destination,
        timeDelta: 0,
      };
      const source = new PositionalAudio(listener as unknown as AudioListener);
      source.panner.panningModel = "equalpower";
      source.panner.rolloffFactor = 0;
      source.setBuffer(buffer).play();
      source.position.set(-2, 0, -1);
      source.updateMatrixWorld(true);
      listener.timeDelta = duration;
      source.position.x = 2;
      source.updateMatrixWorld(true);
    } else {
      const plugin = new SpatialAudioPlugin(new Group(), ctx.listener);
      const node = new Group();
      node.position.set(-2, 0, -1);
      const handle = plugin.createPanner(node, ctx.destination, (p) => {
        p.panningModel = "equalpower";
        p.rolloffFactor = 0;
      });
      new AudioBufferPlayer(ctx, buffer, handle.panner).play();
      plugin.update(ctx.currentTime);
      node.position.set(2, 0, -1);
      plugin.update(ctx.currentTime + duration);
    }
    const result = await ctx.startRendering();
    return [64, 256, 512, 768, 1024, 1536].map(
      (i) => result.getChannelData(1)[i],
    );
  }
  return Promise.all([render(false), render(true)]);
}
declare global {
  interface Window {
    movingPoseReference: typeof movingPoseReference;
  }
}
window.movingPoseReference = movingPoseReference;

async function clonedAudioReference() {
  const hz = 8192;
  async function render(reference: boolean) {
    const ctx = new OfflineAudioContext(1, 1024, hz);
    const buffer = ctx.createBuffer(1, 512, hz);
    for (let i = 0; i < buffer.length; i++)
      buffer.getChannelData(0)[i] = (i + 1) / 1024;
    const offset = 64 / hz,
      duration = 256 / hz,
      delay = 128 / hz;
    if (reference) {
      const source = new ReferenceAudio({
        context: ctx,
        getInput: () => ctx.destination,
      } as unknown as AudioListener);
      source.setBuffer(buffer);
      source.offset = offset;
      source.duration = duration;
      source.setLoop(true);
      source.setLoopStart(32 / hz);
      source.setLoopEnd(192 / hz);
      source.play();
      const copy = source.clone();
      copy.play(delay);
    } else {
      const source = new AudioBufferPlayer(ctx, buffer, ctx.destination, {
        offset,
        duration,
      });
      source.setLoop(true, 32 / hz, 192 / hz);
      source.play();
      const copy = source.clone();
      copy.play(undefined, delay);
    }
    return (await ctx.startRendering()).getChannelData(0);
  }
  const [native, ref] = await Promise.all([render(false), render(true)]);
  let error = 0;
  for (let i = 0; i < native.length; i++)
    error = Math.max(error, Math.abs(native[i] - ref[i]));
  return {
    error,
    first: native[0],
    copy: native[128],
    last: native[383],
    after: native[384],
  };
}
declare global {
  interface Window {
    clonedAudioReference: typeof clonedAudioReference;
  }
}
window.clonedAudioReference = clonedAudioReference;

async function replacedAudioReference() {
  const hz = 8192;
  async function render(reference: boolean) {
    const ctx = new OfflineAudioContext(1, 640, hz),
      first = ctx.createBuffer(1, 256, hz),
      next = ctx.createBuffer(1, 256, hz);
    first.getChannelData(0).fill(0.25);
    next.getChannelData(0).fill(0.75);
    let replace: () => void;
    if (reference) {
      const source = new ReferenceAudio({
        context: ctx,
        getInput: () => ctx.destination,
      } as unknown as AudioListener);
      source.autoplay = true;
      source.setBuffer(first);
      replace = () => {
        source.setBuffer(next);
      };
    } else {
      const source = new AudioBufferPlayer(ctx, first, ctx.destination);
      source.play();
      replace = () => {
        source.setBuffer(next, true);
      };
    }
    const change = ctx.suspend(384 / hz).then(() => {
      replace();
      return ctx.resume();
    });
    const [audio] = await Promise.all([ctx.startRendering(), change]);
    return audio.getChannelData(0);
  }
  const [a, b] = await Promise.all([render(false), render(true)]);
  let error = 0;
  for (let i = 0; i < a.length; i++)
    error = Math.max(error, Math.abs(a[i] - b[i]));
  return [error, a[64], a[300], a[500]];
}
declare global {
  interface Window {
    replacedAudioReference: typeof replacedAudioReference;
  }
}
window.replacedAudioReference = replacedAudioReference;

/** One continuous signal exposes stale edges when replacing and removing live filters. */
async function routingReference(reference: boolean) {
  const ctx = new OfflineAudioContext(1, 3072, 8192);
  const signal = ctx.createConstantSource();
  signal.offset.value = 0.5;
  const first = ctx.createGain(),
    second = ctx.createGain();
  first.gain.value = 0.5;
  second.gain.value = 0.25;
  let change: (filter: GainNode | null) => void;
  let spectrum: AudioAnalyser | AudioFrequencyAnalyser;
  if (reference) {
    ReferenceContext.setContext(ctx);
    const listener = new AudioListener();
    const parent = new ReferenceGroup();
    parent.position.set(1, 2, 3);
    parent.rotation.y = Math.PI / 2;
    parent.add(listener);
    listener.position.set(0, 0, 1);
    listener.rotation.x = Math.PI / 6;
    parent.updateMatrixWorld(true);
    listener.setMasterVolume(0.5);
    const voice = new ReferenceAudio(listener);
    voice.setNodeSource(signal);
    voice.setVolume(0.75);
    const meter = new AudioAnalyser(voice, 256);
    meter.analyser.smoothingTimeConstant = 0;
    spectrum = meter;
    change = (filter) =>
      filter ? listener.setFilter(filter) : listener.removeFilter();
  } else {
    const parent = new Group(),
      head = new Group();
    parent.position.set(1, 2, 3);
    parent.transform.rotation.set(0, Math.SQRT1_2, 0, Math.SQRT1_2);
    parent.add(head);
    head.position.set(0, 0, 1);
    head.transform.rotation.set(
      Math.sin(Math.PI / 12),
      0,
      0,
      Math.cos(Math.PI / 12),
    );
    new SpatialAudioPlugin(head, ctx.listener).update();
    const listener = new AudioBus(ctx.destination);
    const voice = new AudioBus(listener.input);
    signal.connect(voice.input);
    listener.output.gain.setTargetAtTime(0.5, 0, 0.01);
    voice.output.gain.setTargetAtTime(0.75, 0, 0.01);
    const tap = ctx.createAnalyser();
    tap.smoothingTimeConstant = 0;
    voice.output.connect(tap);
    spectrum = new AudioFrequencyAnalyser(tap, 256);
    change = (filter) => listener.setFilters(filter ? [filter] : []);
  }
  change(first);
  signal.start();
  const replace = ctx.suspend(1024 / 8192).then(() => {
    change(second);
    return ctx.resume();
  });
  let bins: number[] = [],
    average = 0;
  const remove = ctx.suspend(2048 / 8192).then(() => {
    bins = Array.from(spectrum.getFrequencyData());
    average = spectrum.getAverageFrequency();
    change(null);
    return ctx.resume();
  });
  const [output] = await Promise.all([ctx.startRendering(), replace, remove]);
  const l = ctx.listener;
  const pose = [
    l.positionX,
    l.positionY,
    l.positionZ,
    l.forwardX,
    l.forwardY,
    l.forwardZ,
    l.upX,
    l.upY,
    l.upZ,
  ].map((p) => p.value);
  return { samples: Array.from(output.getChannelData(0)), pose, bins, average };
}
declare global {
  interface Window {
    routingReference: typeof routingReference;
  }
}
window.routingReference = routingReference;
