import { Group } from "@fourjs/scene";
import {
  AudioBufferPlayer,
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
