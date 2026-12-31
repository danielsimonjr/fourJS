import { afterEach, expect, it, vi } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  WebGPURenderer,
  WebGLRenderer,
  WebGLRenderTarget,
  MeshBasicNodeMaterial,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Mesh,
  Scene,
  PerspectiveCamera,
  Color,
  Vector2,
  Vector4,
  ArrayCamera,
  WebGLCubeRenderTarget,
  LinearSRGBColorSpace,
  Group,
} from "../src/compat/webgpu.js";
import { float, vec2, vec3, vec4 } from "../src/compat/tsl.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function canvas() {
  return { width: 4, height: 5, style: {}, getContext: vi.fn(() => null) };
}

// Keep the native scene, resource and draw state. Only stub calls crossing
// the device boundary. Pixel comparisons live in the browser suite.
function device(Backend, element, floatRenderTargets = false) {
  const b = Backend.prototype;
  const initialize = vi.spyOn(b, "initialize").mockResolvedValue();
  if (Backend === WebglRenderer)
    vi.spyOn(b, "initialized", "get").mockReturnValue(true);
  vi.spyOn(b, "capabilities", "get").mockReturnValue({ floatRenderTargets });
  const resize = vi
    .spyOn(b, "resize")
    .mockImplementation((w, h, resolution = 1) => {
      element.width = Math.round(w * resolution);
      element.height = Math.round(h * resolution);
    });
  const render = vi.spyOn(b, "render").mockImplementation(() => {});
  const effect = vi.spyOn(b, "renderEffect").mockImplementation(() => {});
  const read = vi
    .spyOn(b, "readPixels")
    .mockResolvedValue(new Uint8Array([3, 5, 7, 255]));
  const dispose = vi.spyOn(b, "dispose").mockImplementation(() => {});
  return { initialize, resize, render, effect, read, dispose };
}

it("requires an explicit surface without a DOM and rejects canvases without WebGL2", () => {
  expect(() => new WebGPURenderer()).toThrow(/canvas/);
  expect(() => new WebGLRenderer({ canvas: canvas() })).toThrow(
    /initialization/,
  );
});

it("synchronizes canvas dimensions, resolves sRGB once and keeps linear targets independent", async () => {
  const c = canvas();
  const d = device(WebglRenderer, c);
  vi.stubGlobal("document", { createElement: vi.fn(() => c) });
  const r = new WebGLRenderer({ alpha: true });
  expect(r.isWebGLRenderer).toBe(true);
  expect(r.getContext()).toBeNull();
  expect(c.getContext).toHaveBeenCalledWith("webgl2");
  expect(r.getClearAlpha()).toBe(0);
  expect(r.getPixelRatio()).toBe(1);
  r.setSize(17, 11);
  expect(c.style).toEqual({ width: "17px", height: "11px" });
  r.setPixelRatio(1.5);
  expect(d.resize).toHaveBeenLastCalledWith(25 / 1.5, 16 / 1.5, 1.5);
  expect(r.getSize(new Vector2()).toArray()).toEqual([17, 11]);
  expect(r.getDrawingBufferSize(new Vector2()).toArray()).toEqual([25, 16]);
  expect(() => r.setPixelRatio(0)).toThrow(RangeError);
  expect(() => r.setSize(-1, 1)).toThrow(RangeError);
  const s = new Scene(),
    camera = new PerspectiveCamera(),
    m = new Mesh();
  s.add(m);
  r.setClearColor(0xff0000);
  r.setClearAlpha(0.25);
  expect(r.getClearColor(new Color()).getHex()).toBe(0xff0000);
  r.render(s, camera);
  const output = d.render.mock.calls[0][3];
  expect(d.render.mock.calls[0][1][0].clearColor).toEqual([1, 0, 0, 0.25]);
  expect(d.effect.mock.calls[0][0].source).toBe(output.colorTexture);
  r.setSize(10, 4, false);
  s.add(camera);
  s.background = new Color(0x00ff00);
  r.render(s, camera);
  expect([output.width, output.height]).toEqual([15, 6]);
  expect(d.render.mock.calls[1][1][0].clearColor).toEqual([0, 1, 0, 1]);
  const t = new WebGLRenderTarget();
  t.setSize(2, 3);
  expect([t.width, t.height, t.texture]).toEqual([2, 3, t.native.colorTexture]);
  r.setRenderTarget(t);
  expect(r.getRenderTarget()).toBe(t);
  r.render(s, camera);
  expect(d.render.mock.calls[2][3]).toBe(t.native);
  const dst = new Uint8Array(4);
  expect(await r.readRenderTargetPixelsAsync(t, 1, 0, 1, 1, dst)).toBe(dst);
  expect([...dst]).toEqual([3, 5, 7, 255]);
  expect(await r.readRenderTargetPixelsAsync(t, 1, 0, 1, 1)).toEqual(dst);
  r.setRenderTarget(null);
  r.outputColorSpace = LinearSRGBColorSpace;
  r.autoClear = false;
  r.render(new Group(), camera);
  expect(d.render.mock.calls[3][3]).toBeUndefined();
  r.setSize(0, 0);
  r.render(s, camera);
  expect(d.render).toHaveBeenCalledTimes(4);
  expect(d.effect).toHaveBeenCalledTimes(2);
  t.dispose();
  await r.init();
  r.dispose();
  r.dispose();
  expect(d.dispose).toHaveBeenCalledTimes(1);
  expect(() => r.init()).toThrow(/disposed/);
});

it("waits for WebGPU initialization once across async renders and cancels old frames", async () => {
  const c = canvas(),
    d = device(WebgpuRenderer, c, true);
  const r = new WebGPURenderer({ canvas: c });
  const s = new Scene(),
    camera = new PerspectiveCamera();
  expect(() => r.render(s, camera)).toThrow(/init/);
  r.setSize(10, 20);
  expect(c.width).toBe(10);
  await Promise.all([r.renderAsync(s, camera), r.renderAsync(s, camera)]);
  expect(d.initialize).toHaveBeenCalledTimes(1);
  expect(d.resize).toHaveBeenCalledWith(10, 20, 1);
  expect(d.effect).toHaveBeenCalledTimes(2);
  await expect(r.setAnimationLoop(() => {})).rejects.toThrow(/scheduler/);
  expect(r.getAnimationLoop()).toBeNull();
  const frames = [],
    cancel = vi.fn(),
    loop = vi.fn();
  vi.stubGlobal("requestAnimationFrame", (cb) => frames.push(cb));
  vi.stubGlobal("cancelAnimationFrame", cancel);
  await r.setAnimationLoop(loop);
  frames[0](12);
  await r.setAnimationLoop(null);
  expect(cancel).toHaveBeenCalledWith(2);
  frames[1](13);
  expect(loop.mock.calls).toEqual([[12]]);
  r.dispose();
  await expect(r.setAnimationLoop(loop)).rejects.toThrow(/live/);
  const other = new WebGPURenderer({ canvas: c });
  const pending = other.init();
  other.dispose();
  await pending;
  expect(d.resize).toHaveBeenCalledTimes(1);
});

it("reuses node graphs for draw-state changes and rebuilds for expression changes", () => {
  const m = new MeshBasicNodeMaterial();
  const first = m.native;
  m.depthWrite = false;
  expect(m.native).toBe(first);
  expect(m.native.depthWrite).toBe(false);
  m.color.setHex(0xff0000);
  expect(m.native).not.toBe(first);
  m.colorNode = float(0.4);
  m.transparent = true;
  m.opacity = 0.3;
  const scalar = m.native;
  expect(scalar.opacity).toBeCloseTo(0.3);
  m.colorNode = vec3(0, 1, 0);
  m.opacityNode = float(0.2);
  expect(m.native.opacity).toBe(1);
  m.colorNode = vec4(1, 1, 1, 1);
  expect(m.native).not.toBe(scalar);
  m.colorNode = vec2(0, 0);
  expect(() => m.native).toThrow(/colorNode/);
  m.dispose();
});

it("starts only the last requested loop after WebGPU initialization and cancels on disposal", async () => {
  const c = canvas(),
    d = device(WebgpuRenderer, c);
  const frames = [],
    first = vi.fn(),
    last = vi.fn();
  vi.stubGlobal("requestAnimationFrame", (cb) => frames.push(cb));
  const r = new WebGPURenderer({ canvas: c });
  const pending = [r.setAnimationLoop(first), r.setAnimationLoop(last)];
  expect(r.getAnimationLoop()).toBeNull();
  await Promise.all(pending);
  expect(d.initialize).toHaveBeenCalledTimes(1);
  expect(r.getAnimationLoop()).toBe(last);
  expect(frames).toHaveLength(1);
  frames[0](30);
  expect(last).toHaveBeenCalledWith(30);
  r.dispose();
  frames[1](40);
  expect(last).toHaveBeenCalledTimes(1);
  expect(r.getAnimationLoop()).toBeNull();
  const next = new WebGPURenderer({ canvas: c });
  const start = next.setAnimationLoop(first);
  next.dispose();
  await start;
  expect(next.getAnimationLoop()).toBeNull();
  expect(frames).toHaveLength(2);
});

it("invalidates old WebGL frames even if the same callback is reinstalled", () => {
  const c = canvas();
  device(WebglRenderer, c);
  const frames = [],
    loop = vi.fn();
  vi.stubGlobal("requestAnimationFrame", (cb) => frames.push(cb));
  const r = new WebGLRenderer({ canvas: c });
  expect(r.setAnimationLoop(loop)).toBeUndefined();
  r.setAnimationLoop(loop);
  frames[0](0);
  frames[1](12);
  expect(loop.mock.calls).toEqual([[12]]);
  r.dispose();
});

it.each([MeshBasicMaterial, MeshStandardMaterial])(
  "retains a live target as a %s map across resize",
  (Material) => {
    const target = new WebGLRenderTarget(10, 10);
    const value = new Material({ map: target.texture });
    expect(value.map).toBe(target.texture);
    expect(value.native.map).toBe(target.native.colorTexture);
    target.setSize(7, 4);
    expect(value.native.map.width).toBe(7);
    expect(() => value.toJSON()).toThrow(/Render target/);
    value.map = null;
    expect(value.native.map).toBeNull();
    value.dispose();
    target.dispose();
  },
);

it.each([
  [WebGLRenderer, WebglRenderer],
  [WebGPURenderer, WebgpuRenderer],
])(
  "keeps %s canvas state independent from cameras and targets",
  async (Renderer, Backend) => {
    const c = canvas();
    const { render, effect } = device(Backend, c);
    const r = new Renderer({ canvas: c });
    const scene = new Scene(),
      camera = new PerspectiveCamera(),
      rect = new Vector4();
    const target = new WebGLRenderTarget(9, 7);
    const cube = new WebGLCubeRenderTarget(8);
    function draw(source = camera) {
      r.render(scene, source);
      return render.mock.lastCall[1][0];
    }
    try {
      r.setSize(20, 10);
      r.setDrawingBufferSize(17, 11, 1.5);
      expect(c.style).toEqual({ width: "20px", height: "10px" });
      expect(r.getViewport(rect)).toBe(rect);
      expect(rect.toArray()).toEqual([0, 0, 17, 11]);
      expect(r.getScissor(rect).toArray()).toEqual([0, 0, 17, 11]);
      expect(r.getScissorTest()).toBe(false);
      expect(r.getCurrentViewport(rect).toArray()).toEqual([0, 0, 25, 16]);
      expect(r.getDrawingBufferSize(new Vector2()).toArray()).toEqual([25, 16]);
      const authored = new Vector4(2, 3, 12, 6);
      r.setViewport(authored);
      authored.set(4, 1, 5, 8);
      r.setScissor(authored);
      authored.set(0, 0, 1, 1);
      r.setScissorTest(true);
      await r.init();
      expect(r.getViewport(rect).toArray()).toEqual([2, 3, 12, 6]);
      expect(r.getCurrentViewport(rect).toArray()).toEqual([3, 4, 18, 9]);
      expect(r.getScissor(rect).toArray()).toEqual([4, 1, 5, 8]);
      const submitted = draw();
      expect(submitted).toMatchObject({
        normalized: false,
        x: 3,
        y: 4,
        width: 18,
        height: 9,
        clearSurface: true,
        scissor: { x: 6, y: 1, width: 7, height: 12 },
      });
      expect(effect.mock.lastCall[0].scissor).toEqual(submitted.scissor);
      r.setRenderTarget(target);
      expect(r.getCurrentViewport(rect).toArray()).toEqual([0, 0, 9, 7]);
      expect(draw()).toMatchObject({ normalized: true, width: 1, height: 1 });
      expect(render.mock.lastCall[1][0].scissor).toBeUndefined();
      r.setRenderTarget(cube, 3, 1);
      expect(r.getCurrentViewport(rect).toArray()).toEqual([0, 0, 4, 4]);
      r.setRenderTarget(null);
      camera.viewport = new Vector4(3, 7, 8, 8);
      const eye = draw(new ArrayCamera([camera]));
      expect(eye).toMatchObject({
        x: 3,
        y: 7,
        width: 8,
        height: 8,
        cameraIndex: 0,
      });
      expect(eye.scissor).toBeUndefined();
      expect(draw()).toEqual(submitted);
      r.autoClear = false;
      effect.mockClear();
      const empty = new PerspectiveCamera(),
        right = new PerspectiveCamera();
      empty.viewport = new Vector4(16, 0, 0, 12);
      right.viewport = new Vector4(18, 0, 5, 12);
      draw(new ArrayCamera([camera, empty, right]));
      expect(effect.mock.calls.map(([pass]) => pass.scissor)).toEqual([
        { x: 3, y: 7, width: 8, height: 8 },
        { x: 18, y: 0, width: 5, height: 12 },
      ]);
      draw(new ArrayCamera([empty]));
      expect(effect).toHaveBeenCalledTimes(2);
      r.setScissor(2, 2, 3, 4);
      const overlay = draw();
      expect(overlay.clearColor).toBeUndefined();
      expect(overlay.clearSurface).toBeUndefined();
      expect(overlay.scissor).toEqual({ x: 3, y: 3, width: 4, height: 6 });
      expect(effect.mock.lastCall[0].scissor).toEqual({
        x: 3,
        y: 4,
        width: 4,
        height: 5,
      });
      r.setScissorTest(false);
      r.setViewport(1, 1, 6, 6);
      expect(draw().scissor).toBeUndefined();
      expect(effect.mock.lastCall[0].scissor).toEqual({
        x: 1,
        y: 1,
        width: 9,
        height: 9,
      });
      expect(r.getScissor(rect).toArray()).toEqual([2, 2, 3, 4]);
      r.setPixelRatio(2);
      expect(r.getViewport(rect).toArray()).toEqual([0, 0, 17, 11]);
      expect(r.getScissor(rect).toArray()).toEqual([2, 2, 3, 4]);
      expect(draw().normalized).toBe(true);
      r.setDrawingBufferSize(0, 1, 1);
      expect(r.getDrawingBufferSize(new Vector2()).toArray()).toEqual([0, 1]);
      r.setDrawingBufferSize(1, 0, 1);
      expect(r.getDrawingBufferSize(new Vector2()).toArray()).toEqual([1, 0]);
      c.width = c.height = 1;
      render.mockClear();
      r.render(scene, camera);
      expect(render).not.toHaveBeenCalled();
    } finally {
      r.dispose();
      target.dispose();
      cube.dispose();
    }
  },
);

it("rejects malformed canvas state and out-of-bounds WebGPU viewports before submission", async () => {
  const c = canvas(),
    { render } = device(WebgpuRenderer, c);
  const r = new WebGPURenderer({ canvas: c });
  await r.init();
  const camera = new PerspectiveCamera(),
    scene = new Scene(),
    rect = new Vector4();
  try {
    r.setViewport(1, 0, 2, 3);
    for (const args of [
      [NaN, 1, 1],
      [1, -2, 1],
      [1, 1, NaN],
      [1, 1, 0],
      [8193, 1, 2],
      [1, 8193, 2],
    ]) {
      expect(() => r.setDrawingBufferSize(...args)).toThrow(RangeError);
    }
    expect(r.getPixelRatio()).toBe(1);
    expect(r.getSize(new Vector2()).toArray()).toEqual([4, 5]);
    expect(() => r.setViewport(1, NaN, 1, 1)).toThrow(RangeError);
    expect(() => r.setViewport(1, 1, -1, 1)).toThrow(RangeError);
    expect(() => r.setScissor(0, 0, 0, -1)).toThrow(RangeError);
    expect(r.getViewport(rect).toArray()).toEqual([1, 0, 2, 3]);
    expect(r.getScissor(rect).toArray()).toEqual([0, 0, 4, 5]);
    for (const args of [
      [-1, 0, 1, 1],
      [0, -1, 1, 1],
      [0, 0, 5, 5],
      [0, 0, 4, 6],
      [0, 0, 1e12, 2],
    ]) {
      r.setViewport(...args);
      expect(() => r.render(scene, camera)).toThrow(RangeError);
    }
    const eye = new ArrayCamera([camera]);
    camera.viewport = new Vector4(0, 0, 5, 5);
    expect(() => r.render(scene, eye)).toThrow(/WebGPU viewports/);
    const target = new WebGLRenderTarget(3, 2);
    r.setRenderTarget(target);
    camera.viewport.set(0, 0, 4, 2);
    expect(() => r.render(scene, eye)).toThrow(/WebGPU viewports/);
    camera.viewport.set(0, 0, 3, 3);
    expect(() => r.render(scene, eye)).toThrow(/WebGPU viewports/);
    target.dispose();
    expect(render).not.toHaveBeenCalled();
  } finally {
    r.dispose();
  }
});

it("replays the recorded lower-left WebGL viewport and scissor at both pixel ratios", () => {
  const read = recorded(
    new URL(
      "../../../tests/browser/fixtures/r187-webgl-context-page.mjs",
      import.meta.url,
    ),
  ).inOrder("page");
  const c = canvas(),
    { render } = device(WebglRenderer, c);
  const renderer = new WebGLRenderer({ canvas: c });
  try {
    for (const ratio of [1, 2]) {
      renderer.setDrawingBufferSize(8, 8, ratio);
      renderer.setViewport(1, 2, 5, 4);
      renderer.setScissor(1, 2, 5, 4);
      renderer.setScissorTest(true);
      renderer.render(new Scene(), new PerspectiveCamera());
      expect(renderer.getDrawingBufferSize(new Vector2()).toArray()).toEqual(
        read("buffer size"),
      );
      expect(renderer.getCurrentViewport(new Vector4()).toArray()).toEqual(
        read("viewport"),
      );
      const { x, y, width, height } = render.mock.lastCall[1][0].scissor;
      expect([x, y, width, height]).toEqual(read("scissor"));
    }
  } finally {
    renderer.dispose();
  }
});
