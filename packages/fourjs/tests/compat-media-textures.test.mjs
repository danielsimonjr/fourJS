import { afterEach, expect, it, vi } from "vitest";
import { Vector3 } from "@fourjs/math";
import {
  CanvasTexture,
  DataTexture,
  ImageUtils,
  LinearFilter,
  Source,
  Texture,
  TextureSource,
  VideoTexture,
  VideoFrameTexture,
} from "../src/compat/texture.js";
import { MeshBasicMaterial } from "../src/compat/basic.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(
  new URL("../../render-canvas/tests/linear-image.test.mjs", import.meta.url),
);

afterEach(() => vi.unstubAllGlobals());

const topDown = [255, 0, 0, 255, 0, 0, 255, 255];
const bottomUp = [0, 0, 255, 255, 255, 0, 0, 255];

function host() {
  const draw = vi.fn();
  const read = vi.fn();
  const write = vi.fn();
  class Surface {
    constructor(width = 1, height = 1) {
      this.width = width;
      this.height = height;
    }
    getContext(kind) {
      expect(kind).toBe("2d");
      return {
        clearRect() {},
        drawImage: (source, ...args) => {
          draw(source, ...args);
          this.pixels = source.pixels;
        },
        createImageData: (width, height) => ({
          data: new Uint8ClampedArray(width * height * 4),
        }),
        getImageData: (x, y, width, height) => {
          read(x, y, width, height);
          return { width, height, data: Uint8ClampedArray.from(this.pixels) };
        },
        putImageData: (pixels) => {
          this.pixels = pixels.data;
          write(pixels.data);
        },
      };
    }
    toDataURL(type) {
      return "data:" + type + ",snapshot";
    }
  }
  vi.stubGlobal("document", { createElement: () => new Surface() });
  return { Surface, draw, read, write };
}

it("replaces a bound placeholder only after a loaded image is ready and uses intrinsic dimensions", () => {
  const { draw } = host();
  const texture = new Texture();
  const material = new MeshBasicMaterial({ map: texture });
  const binding = material.native.map;
  expect(texture.source).toBeInstanceOf(Source);
  expect(Source).toBe(TextureSource);
  expect(texture.source.isSource).toBe(true);
  const image = {
    width: 10,
    height: 10,
    naturalWidth: 1,
    naturalHeight: 2,
    complete: false,
    pixels: topDown,
  };
  texture.image = image;
  texture.needsUpdate = true;
  expect(binding.data).toBeNull();
  expect(draw).not.toHaveBeenCalled();
  image.complete = true;
  texture.source.dataReady = false;
  texture.needsUpdate = true;
  expect(binding.data).toBeNull();
  expect(texture.source.getSize(new Vector3()).toArray()).toEqual([1, 2, 0]);
  texture.source.dataReady = true;
  texture.needsUpdate = true;
  expect(texture.native).toBe(binding);
  expect([texture.width, texture.height]).toEqual([1, 2]);
  expect(draw).toHaveBeenCalledWith(image, 0, 0);
  expect([...binding.data]).toEqual(bottomUp);
  texture.flipY = false;
  texture.needsUpdate = true;
  expect([...binding.data]).toEqual(topDown);
  const bitmap = { width: 1, height: 2, close: vi.fn(), pixels: bottomUp };
  texture.image = bitmap;
  texture.needsUpdate = true;
  expect([...binding.data]).toEqual(bottomUp);
  expect(texture.image).toBe(bitmap);
  expect(material.native.map).toBe(binding);
  texture.dispose();
  expect(bitmap.close).not.toHaveBeenCalled();
  material.dispose();
});

it("captures current canvas pixels on request, shares cloned sources and serializes through a browser encoder", () => {
  const { Surface, read } = host();
  vi.stubGlobal("OffscreenCanvas", Surface);
  const canvas = new Surface(1, 2);
  canvas.pixels = topDown;
  const texture = new CanvasTexture(canvas);
  expect(texture.version).toBe(1);
  expect(texture.source.toJSON().url).toBe("data:image/png,snapshot");
  expect(texture.native.data).toEqual(Uint8Array.from(bottomUp));
  const clone = texture.clone();
  expect(clone.isCanvasTexture).toBe(true);
  expect(clone.source).toBe(texture.source);
  canvas.pixels = bottomUp;
  expect(texture.native.data).toEqual(Uint8Array.from(bottomUp));
  texture.needsUpdate = true;
  expect(texture.native.data).toEqual(Uint8Array.from(topDown));
  expect(clone.native).not.toBe(texture.native);
  expect(read).toHaveBeenCalledTimes(3);
  texture.dispose();
  clone.dispose();
});

it("uploads ImageData directly, preserves byte validation, and rejects invalid or tainted snapshots", () => {
  const pixels = { data: Uint8ClampedArray.from(topDown), width: 1, height: 2 };
  const texture = new Texture(pixels);
  expect([...texture.native.data]).toEqual(bottomUp);
  expect(() => new DataTexture(pixels.data, 1, 2).native).toThrow(/Uint8Array/);
  const existing = texture.native.data;
  texture.image = { width: 9999999, height: 100 };
  expect(() => (texture.needsUpdate = true)).toThrow(/64 MiB/);
  expect(texture.native.data).toBe(existing);
  expect(() => new Texture({ width: 1, height: 1 }).native).toThrow(
    /canvas host/,
  );
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        return null;
      }
    },
  );
  expect(
    () => new Texture({ width: 2, height: 1, naturalWidth: 1 }).native,
  ).toThrow(/2D canvas/);
  const { read, Surface } = host();
  vi.stubGlobal("OffscreenCanvas", Surface);
  read.mockImplementation(() => {
    throw new Error("tainted");
  });
  texture.image = { width: 2, height: 1, pixels: topDown };
  expect(() => (texture.needsUpdate = true)).toThrow(/tainted/);
  expect(texture.native.data).toBe(existing);
  texture.dispose();
});

it("mirrors ready-state polling at unchanged playback times and releases media callbacks on replacement", () => {
  const video = {
    videoWidth: 0,
    videoHeight: 0,
    currentTime: 0,
    readyState: 0,
    pixels: topDown,
  };
  const texture = new VideoTexture(video);
  expect(texture.generateMipmaps).toBe(false);
  expect(texture.minFilter).toBe(LinearFilter);
  const binding = texture.native;
  expect(binding.data).toBeNull();
  texture.update();
  expect(texture.version).toBe(0);
  const { read } = host();
  Object.assign(video, { videoWidth: 1, videoHeight: 2, readyState: 2 });
  texture.update();
  expect(texture.version).toBe(1);
  expect([...binding.data]).toEqual(bottomUp);
  const previous = binding.version;
  video.pixels = bottomUp;
  texture.update();
  expect(binding.version).toBeGreaterThan(previous);
  expect([...binding.data]).toEqual(topDown);
  expect(read).toHaveBeenCalledTimes(2);
  const hooks = new Set();
  const next = {
    ...video,
    requestVideoFrameCallback: vi.fn((cb) => {
      hooks.add(cb);
      return cb;
    }),
    cancelVideoFrameCallback: vi.fn((cb) => hooks.delete(cb)),
  };
  texture.image = next;
  texture.update();
  texture.update();
  expect(read).toHaveBeenCalledTimes(3);
  const copy = texture.clone();
  expect(hooks.size).toBe(2);
  expect(copy.native).not.toBe(binding);
  const callback = [...hooks][0];
  hooks.delete(callback);
  callback();
  texture.update();
  expect(read).toHaveBeenCalledTimes(5);
  texture.image = null;
  texture.needsUpdate = true;
  expect(hooks.size).toBe(1);
  expect(binding.data).toBeNull();
  copy.dispose();
  expect(hooks.size).toBe(0);
  expect(() => copy.clone()).toThrow(/disposed/);
  expect(() => copy.update()).toThrow(/disposed/);
  texture.dispose();
});

it("copies each decoded frame before returning, keeps frame clones independent and never closes caller-owned frames", () => {
  host();
  const t = new VideoFrameTexture();
  const frame = {
    displayWidth: 1,
    displayHeight: 2,
    pixels: topDown,
    close: vi.fn(),
  };
  expect([t.width, t.height]).toEqual([0, 0]);
  const handle = t.native;
  expect(handle.data).toBeNull();
  t.setFrame(frame);
  expect(t.image).toBe(frame);
  expect(t.source.getSize(new Vector3()).toArray()).toEqual([1, 2, 0]);
  expect(frame.close).not.toHaveBeenCalled();
  frame.displayWidth = frame.displayHeight = 0;
  frame.pixels = null;
  const copy = t.clone();
  expect([t.width, t.height]).toEqual([1, 2]);
  expect(copy.native.data).not.toBe(handle.data);
  expect([...copy.native.data]).toEqual(bottomUp);
  t.setFrame({ displayWidth: 1, displayHeight: 1, pixels: [4, 5, 6, 7] });
  expect(t.native).toBe(handle);
  expect([...handle.data]).toEqual([4, 5, 6, 7]);
  expect([...copy.native.data]).toEqual(bottomUp);
  const version = t.version;
  t.update();
  expect(t.version).toBe(version);
  expect(() => t.setFrame(frame)).toThrow(/dimensions/);
  expect([...handle.data]).toEqual([4, 5, 6, 7]);
  t.dispose();
  t.dispose();
  expect(() => t.setFrame(frame)).toThrow(/disposed/);
  expect(() => t.clone()).toThrow(/disposed/);
  copy.dispose();
});

it.each([Uint8Array, Uint8ClampedArray, Float32Array, Float64Array])(
  "converts all channels from sRGB with recorded %s behavior",
  (Type) => {
    const data =
      Type.BYTES_PER_ELEMENT === 1
        ? Type.from({ length: 256 }, (_, i) => i)
        : Type.from([-1, 0, 0.025, 0.5, 1, 2, 3, 0.8]);
    const source = { width: data.length / 4, height: 1, data };
    const result = ImageUtils.sRGBToLinear(source);
    const expected = reference("sRGBToLinear " + Type.name);
    expect(result.data).toBeInstanceOf(Type);
    expect(result.data).not.toBe(data);
    result.data.forEach((v, i) => expect(v).toBeCloseTo(expected.data[i], 8));
  },
);

it("encodes packed image URLs, passes through existing data URLs and converts canvas imagery", () => {
  const src = "data:image/png;base64,AAA";
  expect(ImageUtils.getDataURL({ width: 1, height: 1, src })).toBe(src);
  expect(() =>
    ImageUtils.getDataURL({ width: 1, height: 1, data: null }),
  ).toThrow(/RGBA/);
  const { write } = host();
  const image = { width: 1, height: 1, pixels: [128, 7, 200, 130] };
  expect(ImageUtils.sRGBToLinear(image).pixels).toEqual(
    Uint8ClampedArray.of(55, 1, 147, 57),
  );
  const data = Uint8Array.of(1, 2, 3, 4);
  expect(
    ImageUtils.getDataURL({ width: 1, height: 1, data }, "image/jpeg"),
  ).toBe("data:image/jpeg,snapshot");
  expect(write).toHaveBeenLastCalledWith(Uint8ClampedArray.from(data));
  expect(new Source({ width: 0, height: 0 }).toJSON().url).toBe("");
  expect(new Source({ displayWidth: 1, displayHeight: 1 }).toJSON().url).toBe(
    "",
  );
  expect(new Source({ width: 1, height: 1, data: null }).toJSON().url).toBe("");
});

it("replaces an already-bound frame, copies closed snapshots, and clears a receiver when the source is empty", () => {
  host();
  const source = new VideoFrameTexture();
  const frame = { displayWidth: 2, displayHeight: 1, pixels: topDown };
  source.setFrame(frame);
  frame.displayWidth = frame.displayHeight = 0;
  frame.pixels = null;
  const dst = new VideoFrameTexture();
  dst.setFrame({ displayWidth: 1, displayHeight: 2, pixels: topDown });
  const binding = dst.native;
  expect(dst.copy(source)).toBe(dst);
  expect(dst.native).toBe(binding);
  expect([dst.width, dst.height]).toEqual([2, 1]);
  expect([...binding.data]).toEqual(topDown);
  expect(binding.data).not.toBe(source.native.data);
  const fresh = new VideoFrameTexture().copy(source);
  source.setFrame({ displayWidth: 1, displayHeight: 1, pixels: [1, 2, 3, 4] });
  expect([...fresh.native.data]).toEqual(topDown);
  expect([...binding.data]).toEqual(topDown);
  dst.copy(new VideoFrameTexture());
  expect(binding.data).toBeNull();
  expect([dst.width, dst.height]).toEqual([0, 0]);
  expect(() => dst.copy(new Texture())).toThrow(TypeError);
  dst.dispose();
  expect(() => dst.copy(source)).toThrow(/disposed/);
  fresh.dispose();
  source.dispose();
});

it("rebinds an unbound video on copy and reflects intrinsic playback dimensions", () => {
  const first = {
    videoWidth: 2,
    videoHeight: 1,
    currentTime: 0,
    readyState: 0,
    requestVideoFrameCallback: vi.fn(() => 42),
    cancelVideoFrameCallback: vi.fn(),
  };
  const next = {
    ...first,
    videoWidth: 3,
    requestVideoFrameCallback: vi.fn(() => 7),
    cancelVideoFrameCallback: vi.fn(),
  };
  const dest = new VideoTexture(first);
  const source = new VideoTexture(next);
  dest.copy(source);
  expect(dest.width).toBe(3);
  expect(first.cancelVideoFrameCallback).toHaveBeenCalledWith(42);
  expect(next.requestVideoFrameCallback).toHaveBeenCalledTimes(2);
  dest.dispose();
  source.dispose();
  expect(next.cancelVideoFrameCallback).toHaveBeenCalledTimes(2);
});

it("handles pending media without a canvas and checks serialization size", () => {
  const t = new Texture({
    videoWidth: 1,
    videoHeight: 1,
    readyState: 1,
    currentTime: 0,
  });
  expect(t.native.data).toBeNull();
  t.image = { width: 0, height: 0 };
  t.needsUpdate = true;
  expect(t.native.data).toBeNull();
  t.source.dataReady = false;
  t.needsUpdate = true;
  expect(t.native.data).toBeNull();
  t.image = { width: 1, height: 1, naturalWidth: undefined };
  expect(t.width).toBe(1);
  expect(() =>
    new Source({ width: 1, height: 1, data: new Uint8Array(8) }).toJSON(),
  ).toThrow(/byte count/);
  t.dispose();
});
