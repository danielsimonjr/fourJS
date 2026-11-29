import { Group } from "@fourjs/scene";
import { SpatialAudioPlugin } from "fourJS/scene/audio";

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
