import * as T from "fourJS/compat/webgpu";
import { screenDPR } from "fourJS/compat/tsl";
import { setShaderDrawHooks } from "@fourjs/render";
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

// Read all samples before presentation replaces the canvas texture. WebGPU
// snapshots are enqueued together so a single frame can contain several draws.
async function regions(renderer, points) {
  if (renderer.isWebGLRenderer) {
    const gl = renderer.getContext();
    return points.map(([x, y]) => {
      const bytes = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      return Array.from(bytes.subarray(0, 3));
    });
  }
  const device = renderer.native.nativeDevice;
  const texture = renderer.domElement.getContext("webgpu").getCurrentTexture();
  const buffer = device.createBuffer({
    size: points.length * 4,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  try {
    const encoder = device.createCommandEncoder();
    for (const [index, [x, y]] of points.entries()) {
      encoder.copyTextureToBuffer(
        { texture, origin: [x, texture.height - 1 - y] },
        { buffer, offset: index * 4 },
        [1, 1],
      );
    }
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const bytes = new Uint8Array(buffer.getMappedRange());
    return points.map((_, i) => {
      const rgb = Array.from(bytes.subarray(i * 4, i * 4 + 3));
      return texture.format.startsWith("bgra") ? rgb.reverse() : rgb;
    });
  } finally {
    buffer.destroy();
  }
}

/** Verify clear, draw and nested raster clips on the actual presentation canvas. */
window.compatCanvasRegions = async (gpu, linear) => {
  const renderer = gpu
    ? new T.WebGPURenderer({ canvasCapture: true })
    : new T.WebGLRenderer();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  camera.position.z = 2;
  const scene = new T.Scene();
  const geometry = new T.PlaneGeometry(1, 2);
  const paint = new T.MeshBasicNodeMaterial({ color: 0x0000ff });
  let view;
  setShaderDrawHooks(paint.native, {
    object: (ctx) => {
      view = ctx.viewport;
    },
  });
  const half = new T.Mesh(geometry, paint);
  half.position.x = -0.5;
  const points = [
    [1, 14],
    [4, 14],
    [10, 14],
    [18, 14],
    [21, 14],
    [30, 14],
    [10, 6],
    [10, 21],
    [10, 23],
  ];
  const frames = [];
  try {
    if (linear) renderer.outputColorSpace = T.LinearSRGBColorSpace;
    renderer.setDrawingBufferSize(20, 12, 2);
    document.body.append(renderer.domElement);
    await renderer.init();
    const device = gpu ? renderer.native.nativeDevice : undefined;
    device?.pushErrorScope("validation");
    renderer.setClearColor(0xff0000);
    renderer.render(scene, camera);
    scene.add(half);
    // The left half of the 24 px view reaches x=20. It must not shrink
    // to the left half of the narrower scissor intersection.
    renderer.setViewport(4, 2, 12, 8);
    renderer.setScissor(new T.Vector4(1, 4, 10, 7));
    renderer.setScissorTest(true);
    renderer.setClearColor(0x00ff00);
    renderer.render(scene, camera);
    if (
      view?.x !== 8 ||
      view.y !== 4 ||
      view.width !== 24 ||
      view.height !== 16
    )
      throw Error("Shader hook saw a clipped viewport " + JSON.stringify(view));
    setShaderDrawHooks(paint.native, null);
    frames.push(regions(renderer, points));
    renderer.autoClear = false;
    half.native.scissor = { x: 16, y: 0, width: 12, height: 20 };
    paint.color.setHex(0xffff00);
    renderer.render(scene, camera);
    frames.push(regions(renderer, points));
    renderer.autoClear = true;
    half.native.scissor = null;
    renderer.setScissorTest(false);
    renderer.setClearColor(0xff00ff);
    paint.color.setHex(0xffffff);
    renderer.render(scene, camera);
    frames.push(regions(renderer, points));
    // Changing exposure on a clipped clear must not reprocess earlier panes.
    renderer.toneMapping = T.LinearToneMapping;
    renderer.toneMappingExposure = 0.25;
    renderer.setViewport(0, 0, 0, 0);
    renderer.setScissor(4, 6, 2, 3);
    renderer.setScissorTest(true);
    renderer.setClearColor(0x0000ff);
    renderer.render(scene, camera);
    frames.push(regions(renderer, points));
    // Two inset eyes must leave the gap intact. An overlapping eye receives
    // one transfer, and an empty eye does not reprocess a single pixel.
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, 20, 12);
    renderer.setClearColor(0xffffff);
    renderer.toneMappingExposure = 1;
    half.visible = false;
    renderer.render(scene, camera);
    const eyes = [
      new T.Vector4(0, 0, 6, 24),
      new T.Vector4(16, 0, 6, 24),
      new T.Vector4(18, 0, 3, 24),
      new T.Vector4(25, 0, 0, 24),
    ].map((viewport) => {
      const eye = camera.clone();
      eye.viewport = viewport;
      return eye;
    });
    renderer.autoClear = false;
    renderer.toneMappingExposure = 0.25;
    renderer.render(scene, new T.ArrayCamera(eyes));
    frames.push(regions(renderer, points));
    renderer.toneMappingExposure = 0;
    renderer.render(scene, new T.ArrayCamera([eyes[3]]));
    frames.push(regions(renderer, points));
    const values = await Promise.all(frames);
    if (device) {
      const error = await device.popErrorScope();
      if (error) throw Error(error.message);
    } else if (renderer.getContext().getError())
      throw Error("WebGL canvas state error");
    return values;
  } finally {
    renderer.domElement.remove();
    geometry.dispose();
    paint.dispose();
    renderer.dispose();
  }
};
