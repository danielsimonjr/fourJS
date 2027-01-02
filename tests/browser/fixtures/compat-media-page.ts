import {
  Audio,
  AudioAnalyser,
  AudioContext,
  AudioListener,
  CanvasTexture,
  ImageBitmapLoader,
  ImageLoader,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PlaneGeometry,
  PositionalAudio,
  Scene,
  Texture,
  TextureLoader,
  VideoFrameTexture,
  WebGLRenderer,
  WebGLRenderTarget,
} from "fourJS/compat/three";

/** Transfer raster pixels through the public loaders and read the actual WebGL target. */
async function sampleMaps() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 4;
  const painter = canvas.getContext("2d")!;
  painter.fillStyle = "#ff0000";
  painter.fillRect(0, 0, 4, 4);
  const url = canvas.toDataURL();
  const [image, bitmap, texture] = await Promise.all([
    new ImageLoader().loadAsync(url),
    new ImageBitmapLoader().loadAsync(url),
    new TextureLoader().loadAsync(url),
  ]);
  const maps = [
    texture,
    new Texture(image),
    new Texture(bitmap),
    new CanvasTexture(canvas),
  ];
  const renderer = new WebGLRenderer({
    canvas: document.createElement("canvas"),
  });
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
  camera.position.z = 2;
  const mesh = new Mesh(new PlaneGeometry(2, 2), new MeshBasicMaterial());
  const scene = new Scene().add(camera, mesh);
  const target = new WebGLRenderTarget(8, 8);
  const reads: number[][] = [];
  async function draw(map: Texture) {
    mesh.material.map = map;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    const data = await renderer.readRenderTargetPixelsAsync(target, 4, 4, 1, 1);
    reads.push(Array.from(data));
  }
  try {
    for (const map of maps) await draw(map);
    painter.fillStyle = "#00ff00";
    painter.fillRect(0, 0, 4, 4);
    maps[3].needsUpdate = true;
    await draw(maps[3]);
    if (typeof VideoFrame !== "undefined") {
      const frame = new VideoFrame(canvas, { timestamp: 0 });
      const video = new VideoFrameTexture();
      maps.push(video);
      try {
        video.setFrame(frame);
      } finally {
        frame.close();
      }
      await draw(video);
    }
    return reads;
  } finally {
    mesh.material.dispose();
    mesh.geometry.dispose();
    for (const map of maps) map.dispose();
    bitmap.close();
    target.dispose();
    renderer.dispose();
  }
}

async function mix() {
  const context = new OfflineAudioContext(2, 2048, 48000);
  AudioContext.setContext(context);
  const listener = new AudioListener();
  const sound = new Audio(listener);
  const buffer = context.createBuffer(1, 2048, 48000);
  buffer.getChannelData(0).fill(0.25);
  const analyser = new AudioAnalyser(sound, 256);
  const positional = new PositionalAudio(listener);
  const defaultPanningModel = positional.panner.panningModel;
  // Only the non-positional sound plays. The silent source tracks position
  // without making the offline mix wait for the HRTF filters.
  positional.panner.panningModel = "equalpower";
  positional.position.set(1, 0, -2);
  const scene = new Scene().add(listener, sound, positional);
  try {
    scene.updateMatrixWorld();
    sound.setBuffer(buffer).play();
    const result = await context.startRendering();
    return {
      defaultPanningModel,
      samples: [result.getChannelData(0)[256], result.getChannelData(1)[256]],
      bins: analyser.getFrequencyData().length,
      x: positional.panner.positionX.value,
    };
  } finally {
    analyser.dispose();
    positional.dispose();
    sound.dispose();
    listener.dispose();
    AudioContext.setContext(null);
  }
}

declare global {
  interface Window {
    compatibilityMedia: { sampleMaps: typeof sampleMaps; mix: typeof mix };
  }
}
window.compatibilityMedia = { sampleMaps, mix };
