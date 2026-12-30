import * as T from "fourJS/compat/webgpu";
import { screenDPR } from "fourJS/compat/tsl";
import { ShaderGraphBuilder } from "@fourjs/materials";

/** Read the same target across a fullscreen draw and two inset camera draws. */
window.compatViewClears = async (gpu) => {
  const renderer = gpu ? new T.WebGPURenderer() : new T.WebGLRenderer();
  const target = new T.RenderTarget(24, 16);
  const sample = new T.RenderTarget(1, 1);
  const scene = new T.Scene();
  const left = new T.PerspectiveCamera(60, 1, 0.1, 10);
  const right = new T.PerspectiveCamera(60, 1, 0.1, 10);
  const views = new T.ArrayCamera([left, right]);
  left.viewport = new T.Vector4(4, 2, 6, 10);
  right.viewport = new T.Vector4(14, 4, 8, 8);
  right.layers.set(1);
  const geometry = new T.PlaneGeometry(4, 4);
  const a = new T.Mesh(geometry, new T.MeshBasicMaterial({ color: 0x0000ff }));
  const b = new T.Mesh(geometry, new T.MeshBasicMaterial({ color: 0xffffff }));
  b.layers.set(1);
  a.position.z = b.position.z = -1;
  const row = async (camera) => {
    renderer.render(scene, camera);
    const pixels = await renderer.readRenderTargetPixelsAsync(
      target,
      0,
      8,
      24,
      1,
    );
    return [1, 6, 12, 18, 23].map((x) =>
      Array.from(pixels.subarray(4 * x, 4 * x + 3)),
    );
  };
  try {
    renderer.setSize(17, 11);
    renderer.setPixelRatio(1.5);
    await renderer.init();
    renderer.setRenderTarget(target);
    renderer.setClearColor(0xff0000);
    const first = await row(left);
    scene.add(a, b);
    renderer.setClearColor(0x00ff00);
    const second = await row(views);
    renderer.autoClear = false;
    renderer.setClearColor(0xff00ff);
    a.visible = false;
    b.material.color.setHex(0xffff00);
    const third = await row(views);
    renderer.autoClear = true;
    left.viewport.z = 0;
    const fourth = await row(views);

    const graph = new ShaderGraphBuilder("screen");
    graph.output.color = graph.vec4(screenDPR.build(graph).divide(4), 0, 0, 1);
    const effect = { kind: "graph", graph: graph.graph() };
    const sizes = [];
    for (const dpr of [1.5, 2]) {
      renderer.setPixelRatio(dpr);
      renderer.native.renderEffect({
        kind: "effect",
        source: target.texture,
        target: sample.native,
        effect,
      });
      const pixel = await renderer.readRenderTargetPixelsAsync(
        sample,
        0,
        0,
        1,
        1,
      );
      sizes.push([
        renderer.domElement.width,
        renderer.domElement.height,
        pixel[0],
      ]);
    }
    return { frames: [first, second, third, fourth], sizes };
  } finally {
    geometry.dispose();
    a.material.dispose();
    b.material.dispose();
    target.dispose();
    sample.dispose();
    renderer.dispose();
  }
};
document.body.dataset.compatViews = "ready";
