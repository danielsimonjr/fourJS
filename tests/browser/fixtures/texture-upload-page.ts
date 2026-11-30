import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Rectangle2 } from "@fourjs/math";
import {
  ImageBitmapTexture,
  VideoFrameTexture,
  VideoTexture,
  RenderTarget,
  Renderable,
  type Renderer,
} from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

declare global {
  interface Window {
    fourTextureProbe?: (backend: "webgl" | "webgpu") => Promise<{
      prepared: boolean[];
      initial: number[];
      changed: number[];
      copied: number[];
      snapshot: number[];
      framePixels: number[];
      polledPixels: number[][];
    }>;
  }
}
window.fourTextureProbe = async (backend) => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 4;
  const renderer: Renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const painted = new OffscreenCanvas(2, 2),
    context = painted.getContext("2d")!;
  context.fillStyle = "red";
  context.fillRect(0, 0, 2, 1);
  context.fillStyle = "blue";
  context.fillRect(0, 1, 2, 1);
  const sameSurface = new ImageBitmapTexture(painted, { surface: painted });
  const snapshot = Array.from(sameSurface.data!);
  sameSurface.dispose();
  const bitmap = await createImageBitmap(painted);
  const texture = new ImageBitmapTexture(bitmap, {
    surface: new OffscreenCanvas(1, 1),
    filter: "nearest",
    mipmaps: true,
  });
  bitmap.close(); // GPU restoration/upload must use the retained copy, not the closed host bitmap.
  const copied = Array.from(texture.data!);
  const target = new RenderTarget({ width: 4, height: 4 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.transform.position.z = 2;
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const view = createFullscreenViewport(camera),
    scene = new Scene(),
    geometry = planeGeometry({ width: 2, height: 2 });
  const material = new UnlitMaterial({ map: texture, color: [1, 1, 1, 1] });
  scene.add(new Renderable(geometry, material));
  resolveWorldTransforms(scene);
  const prepared = [await renderer.prepareTexture!(texture)];
  renderer.render(scene, [view], undefined, target);
  const initial = Array.from(
    new Uint8Array(await renderer.readPixels!(target)),
  );
  texture.data!.set([0, 255, 0, 255], 0);
  texture.markDirty(new Rectangle2(0, 0, 1, 1));
  prepared.push(await renderer.prepareTexture!(texture));
  renderer.render(scene, [view], undefined, target);
  const changed = Array.from(
    new Uint8Array(await renderer.readPixels!(target)),
  );
  const frame = new VideoFrame(painted, { timestamp: 1 });
  const frames = new VideoFrameTexture({
    surface: new OffscreenCanvas(1, 1),
    filter: "nearest",
  });
  frames.setFrame(frame);
  frame.close();
  material.map = frames;
  renderer.render(scene, [view], undefined, target);
  const framePixels = Array.from(
    new Uint8Array(await renderer.readPixels!(target)),
  );
  // A canvas-backed host exposes changing frame content with a fixed playback clock.
  const video = Object.assign(painted, {
    videoWidth: 2,
    videoHeight: 2,
    readyState: 2,
    currentTime: 0,
  });
  const playback = new VideoTexture(video, {
    surface: new OffscreenCanvas(1, 1),
    filter: "nearest",
  });
  material.map = playback;
  const polledPixels = [];
  for (const color of ["#ff0000", "#00ff00"]) {
    context.fillStyle = color;
    context.fillRect(0, 0, 2, 2);
    playback.update();
    renderer.render(scene, [view], undefined, target);
    polledPixels.push(
      Array.from(
        new Uint8Array(await renderer.readPixels!(target)).subarray(0, 4),
      ),
    );
  }
  playback.dispose();
  frames.dispose();
  texture.dispose();
  geometry.dispose();
  material.dispose();
  target.dispose();
  renderer.dispose();
  return {
    prepared,
    initial,
    changed,
    copied,
    snapshot,
    framePixels,
    polledPixels,
  };
};
document.body.dataset["textureReady"] = "1";
