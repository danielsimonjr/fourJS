import { afterEach, expect, it, vi } from "vitest";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { liveGeometryCount } from "@fourjs/geometry";
import * as F from "../src/compat/three.js";
import * as W from "../src/compat/webgpu.js";
import { GLTFExporter } from "../src/compat/addons/exporters/GLTFExporter.js";
import { OBJExporter } from "../src/compat/addons/exporters/OBJExporter.js";
import { STLExporter } from "../src/compat/addons/exporters/STLExporter.js";

const float = 0x1406,
  byte = 0x1401;
const field = (buffer = {}) =>
  new F.GLBufferAttribute(buffer, byte, 3, 1, 4, true);
afterEach(() => vi.restoreAllMocks());

it("exposes r187 layout, mutation and revision semantics without fabricating CPU data", () => {
  expect(W.GLBufferAttribute).toBe(F.GLBufferAttribute);
  const initial = {},
    next = {};
  const tint = field(initial);
  expect(tint).toMatchObject({
    isGLBufferAttribute: true,
    buffer: initial,
    type: byte,
    itemSize: 3,
    elementSize: 1,
    normalized: true,
    count: 4,
    version: 0,
    name: "",
  });
  expect("array" in tint).toBe(false);
  tint.name = "Paint";
  tint.normalized = false;
  expect(
    tint.setBuffer(next).setType(float, 4).setItemSize(2).setCount(32),
  ).toBe(tint);
  tint.needsUpdate = false;
  expect(tint.version).toBe(0);
  tint.needsUpdate = true;
  expect(tint).toMatchObject({
    version: 1,
    type: float,
    elementSize: 4,
    itemSize: 2,
    count: 32,
    normalized: false,
  });
  const copy = tint.clone();
  expect(copy).not.toBe(tint);
  expect(copy.buffer).toBe(next);
  expect(copy.name).toBe("Paint");
  expect(copy.setType(0x140b, 2).type).toBe(0x140b);
  expect(tint.type).toBe(float);
  expect(() => JSON.stringify(copy)).toThrow(/CPU data/);
});

it("rejects invalid declarations atomically", () => {
  const tint = field();
  const original = tint.buffer;
  for (const width of [0, 5, 1.1, NaN])
    expect(() => tint.setItemSize(width)).toThrow(RangeError);
  for (const count of [-1, 0.5, NaN, 2 ** 31])
    expect(() => tint.setCount(count)).toThrow(RangeError);
  expect(() => tint.setBuffer(null)).toThrow(TypeError);
  expect(() => tint.setBuffer("buffer")).toThrow(TypeError);
  expect(() => tint.setType(float, 2)).toThrow(RangeError);
  expect(() => tint.setType(1234, 4)).toThrow(RangeError);
  expect(() => {
    tint.normalized = 1;
  }).toThrow(TypeError);
  expect(tint).toMatchObject({
    buffer: original,
    type: byte,
    itemSize: 3,
    elementSize: 1,
    count: 4,
    normalized: true,
  });
});

it("preserves CPU positions, bounds, native buffer ownership and independent clone descriptors", () => {
  const before = liveGeometryCount();
  const geometry = new F.PlaneGeometry(2, 2),
    tint = field();
  const original = geometry.native;
  try {
    for (const key of [
      "position",
      "color",
      "normal",
      "uv",
      "uv1",
      "skinIndex",
      "skinWeight",
      "tangent",
      "a__b",
      "!",
    ])
      expect(() => geometry.setAttribute(key, tint)).toThrow();
    expect(() => geometry.setIndex(tint)).toThrow();
    geometry.setAttribute("paint", tint.setCount(3));
    expect(() => geometry.native).toThrow(/count/);
    expect(original.disposed).toBe(false);
    tint.setCount(4);
    geometry.computeBoundingSphere();
    expect(geometry.boundingSphere.radius).toBeCloseTo(Math.SQRT2);
    expect(geometry.hasAttribute("paint")).toBe(true);
    expect(geometry.getAttribute("paint")).toBe(tint);
    expect(geometry.native.getAttribute("paint")).toBeUndefined();
    const source = geometry.native;
    tint.needsUpdate = true;
    expect(geometry.native).toBe(source);
    const copy = geometry.clone();
    try {
      const attribute = copy.attributes.paint;
      expect(attribute).toBeInstanceOf(F.GLBufferAttribute);
      expect(attribute).not.toBe(tint);
      expect(attribute.buffer).toBe(tint.buffer);
      expect(() => copy.toJSON()).toThrow(/GLBufferAttribute/);
      expect(() => copy.toNonIndexed()).toThrow(/GLBufferAttribute/);
      copy.deleteAttribute("paint");
      expect(copy.native.getAttribute("paint")).toBeUndefined();
      expect(copy.hasAttribute("paint")).toBe(false);
      expect(copy.toJSON().type).toBe("PlaneGeometry");
      expect(geometry.getAttribute("paint")).toBe(tint);
    } finally {
      copy.dispose();
    }
  } finally {
    geometry.dispose();
  }
  expect(liveGeometryCount()).toBe(before);
});

it("requires readable geometry for batch edits and public CPU exporters", async () => {
  const geometry = new F.PlaneGeometry(),
    batch = new F.BatchedMesh(1, 4, 6);
  const id = batch.addGeometry(geometry);
  geometry.setAttribute("paint", field());
  const mesh = new F.Mesh(geometry);
  try {
    expect(() => batch.addGeometry(geometry)).toThrow(/GLBufferAttribute/);
    expect(() => batch.setGeometryAt(id, geometry)).toThrow(
      /GLBufferAttribute/,
    );
    expect(() => new OBJExporter().parse(mesh)).toThrow(/GLBufferAttribute/);
    expect(() => new STLExporter().parse(mesh)).toThrow(/GLBufferAttribute/);
    await expect(new GLTFExporter().parseAsync(mesh)).rejects.toThrow(
      /GLBufferAttribute/,
    );
  } finally {
    batch.dispose();
    batch.material.dispose();
    geometry.dispose();
    mesh.material.dispose();
  }
});

// Only the device boundary is simulated. The native borrow and storage checks
// run unmodified. The browser suite additionally tests pixel output and deletion.
function backend(webgl = true) {
  const handles = new Map();
  const previous = {};
  let bound = previous;
  const context = {
    ARRAY_BUFFER: 34962,
    ARRAY_BUFFER_BINDING: 34964,
    BUFFER_SIZE: 34660,
    getParameter: () => bound,
    bindBuffer: vi.fn((_target, handle) => {
      bound = handle;
    }),
    isBuffer: vi.fn((buffer) => handles.has(buffer)),
    getBufferParameter: () => handles.get(bound),
    deleteBuffer: vi.fn(),
  };
  const canvas = { width: 4, height: 4, getContext: vi.fn(() => context) };
  const prototype = webgl ? WebglRenderer.prototype : WebgpuRenderer.prototype;
  vi.spyOn(prototype, "initialize").mockResolvedValue();
  if (webgl) vi.spyOn(prototype, "initialized", "get").mockReturnValue(true);
  vi.spyOn(prototype, "resize").mockImplementation(() => {});
  const draw = vi.spyOn(prototype, "render").mockImplementation(() => {});
  vi.spyOn(prototype, "dispose").mockImplementation(() => {});
  const renderer = webgl
    ? new F.WebGLRenderer({ canvas })
    : new W.WebGPURenderer({ canvas });
  renderer.outputColorSpace = F.LinearSRGBColorSpace;
  const scene = new F.Scene(),
    camera = new F.PerspectiveCamera();
  camera.position.z = 3;
  const geometry = new F.PlaneGeometry().setAttribute("paint", field());
  const mesh = new F.Mesh(geometry);
  scene.add(mesh, mesh.clone());
  return {
    renderer,
    geometry,
    canvas,
    context,
    draw,
    handles,
    previous,
    mesh,
    render: () => renderer.render(scene, camera),
    dispose() {
      mesh.material.dispose();
      geometry.dispose();
      renderer.dispose();
    },
  };
}

it("checks allocation size, ownership and layout per submission and detaches on errors", () => {
  const {
    geometry,
    render,
    draw,
    context,
    canvas,
    handles,
    previous,
    mesh,
    dispose,
  } = backend();
  try {
    const attr = geometry.getAttribute("paint");
    expect(() => render()).toThrow(/context/);
    handles.set(attr.buffer, 12);
    context.isBuffer.mockClear();
    render();
    expect(draw).toHaveBeenCalledOnce();
    expect(context.isBuffer).toHaveBeenCalledOnce();
    expect(context.getParameter()).toBe(previous);
    handles.set(attr.buffer, 11);
    expect(() => render()).toThrow(/storage/);
    expect(context.getParameter()).toBe(previous);
    expect(draw).toHaveBeenCalledOnce();
    const other = {};
    handles.set(other, 48);
    attr.setBuffer(other).setType(float, 4);
    attr.normalized = false;
    attr.setCount(2);
    expect(() => render()).toThrow(/layout/);
    attr.setCount(4);
    draw.mockImplementationOnce(() => {
      throw Error("interrupted");
    });
    expect(() => render()).toThrow(/interrupted/);
    expect(context.getParameter()).toBe(previous);
    canvas.getContext.mockReturnValueOnce(null);
    expect(() => render()).toThrow(/Missing WebGL/);
    mesh.material.wireframe = true;
    expect(() => render()).toThrow(/original vertex layout/);
    mesh.material.wireframe = false;
    geometry.setAttribute(
      "paint",
      new F.Float32BufferAttribute(new Float32Array(12), 3),
    );
    context.isBuffer.mockClear();
    render();
    expect(context.isBuffer).not.toHaveBeenCalled();
  } finally {
    dispose();
  }
  expect(context.deleteBuffer).not.toHaveBeenCalled();
});

it("rejects GPU-only GL streams on the WebGPU renderer", async () => {
  const { renderer, render, dispose, canvas } = backend(false);
  try {
    await renderer.init();
    expect(() => render()).toThrow(/WebGL renderer/);
    expect(canvas.getContext).not.toHaveBeenCalled();
  } finally {
    dispose();
  }
});
