import { afterEach, expect, it, vi } from "vitest";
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
