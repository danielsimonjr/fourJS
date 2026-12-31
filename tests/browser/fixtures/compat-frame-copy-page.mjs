import * as F from "fourJS/compat/webgpu";

window.compatFrameCopy = async (gpu) => {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const target = new F.RenderTarget(8, 8);
  const frame = new F.FramebufferTexture(2, 2);
  const lens = new F.PerspectiveCamera(60, 1, 0.1, 10);
  const scene = new F.Scene();
  const sky = new F.Scene();
  sky.background = frame;
  const result = [];
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    for (const color of [0xff0000, 0x00ff00]) {
      scene.background = new F.Color(color);
      renderer.render(scene, lens);
      renderer.copyFramebufferToTexture(frame, new F.Vector2(3, 2));
      scene.background = new F.Color(0x0000ff);
      renderer.render(scene, lens);
      renderer.render(sky, lens);
      result.push(
        Array.from(
          await renderer.readRenderTargetPixelsAsync(target, 4, 4, 1, 1),
        ),
      );
    }
    let invalid = 0;
    for (const [x, level] of [
      [7, 0],
      [0, 1],
    ]) {
      try {
        renderer.copyFramebufferToTexture(frame, new F.Vector2(x, 0), level);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        invalid++;
      }
    }
    return [...result, invalid];
  } finally {
    renderer.setRenderTarget(null);
    target.dispose();
    frame.dispose();
    renderer.dispose();
  }
};
document.body.dataset.compatCopy = "ready";
