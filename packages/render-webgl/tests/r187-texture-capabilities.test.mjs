import { expect, it, vi } from "vitest";
import {
  WebGLBackend,
  WebGLCapabilities,
  GLSLNodeBuilder,
  VideoTexture as RefVideo,
  NoColorSpace,
} from "three/webgpu";
import {
  WebGLUtils,
  RGBA_BPTC_Format,
  SRGBColorSpace,
  LinearSRGBColorSpace,
} from "three";
import { GL } from "../src/gl-program.js";
import { Texture, VideoTexture } from "@fourjs/render";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";
import {
  TextureCache,
  queryCompressedFormats,
  queryMaxAnisotropy,
} from "../src/gl-texture.js";

it.each([4, 16])(
  "matches r187 anisotropy ceilings and compressed-format discovery with limit %i",
  (limit) => {
    const { gl } = createRecordingGl();
    gl.compressedTexImage2D = vi.fn();
    const extensions = new Map([
      [
        "EXT_texture_filter_anisotropic",
        { MAX_TEXTURE_MAX_ANISOTROPY_EXT: 0x84ff },
      ],
      ["EXT_texture_compression_bptc", {}],
    ]);
    gl.getExtension = (name) => extensions.get(name) ?? null;
    gl.getParameter = (name) => (name === 0x84ff ? limit : null);
    const backend = new WebGLBackend();
    backend.gl = gl;
    backend.extensions = extensions;
    const caps = new WebGLCapabilities(backend);
    expect(queryMaxAnisotropy(gl)).toBe(caps.getMaxAnisotropy());
    expect(caps.getMaxAnisotropy()).toBe(limit);
    const formats = queryCompressedFormats(gl);
    expect(formats).toEqual(["bc7-rgba-unorm"]);
    for (const [feature, format] of [
      ["bc", "bc7-rgba-unorm"],
      ["astc", "astc-4x4-unorm"],
      ["etc2", "etc2-rgba8unorm"],
    ]) {
      expect(backend.hasFeature("texture-compression-" + feature)).toBe(
        formats.includes(format),
      );
    }
  },
);

it("matches r187 WebGLUtils BC7 enum conversion on both upload paths", () => {
  const { gl } = createRecordingGl();
  gl.compressedTexImage2D = vi.fn();
  gl.getExtension = (name) =>
    name === "EXT_texture_compression_bptc"
      ? {
          COMPRESSED_RGBA_BPTC_UNORM_EXT: 0x8e8c,
          COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT: 0x8e8d,
        }
      : null;
  const ref = WebGLUtils(gl, { get: gl.getExtension });
  const cache = new TextureCache(gl);
  for (const [colorSpace, referenceSpace] of [
    ["linear", LinearSRGBColorSpace],
    ["srgb", SRGBColorSpace],
  ]) {
    const texture = new Texture({
      width: 4,
      height: 4,
      format: "bc7-rgba-unorm",
      levels: [new Uint8Array(16)],
      colorSpace,
    });
    cache.acquire(texture);
    expect(gl.compressedTexImage2D.mock.calls.at(-1)[2]).toBe(
      ref.convert(RGBA_BPTC_Format, referenceSpace),
    );
    texture.dispose();
  }
  cache.dispose();
});

it("matches r187 video orientation and sRGB conversion with native bottom-first uploads", () => {
  const video = { readyState: 2, videoWidth: 1, videoHeight: 2 };
  const surface = {
    width: 1,
    height: 2,
    getContext: () => ({
      drawImage() {},
      clearRect() {},
      getImageData: () => ({
        data: new Uint8Array([1, 2, 3, 255, 4, 5, 6, 255]),
      }),
    }),
  };
  const recorder = createRecordingGl();
  const cache = new TextureCache(recorder.gl);
  const builder = new GLSLNodeBuilder(null, {});
  const ref = new RefVideo(video);
  try {
    for (const [space, refSpace] of [
      ["srgb", SRGBColorSpace],
      ["linear", NoColorSpace],
    ]) {
      const native = new VideoTexture(video, { surface, colorSpace: space });
      try {
        ref.colorSpace = refSpace;
        expect(native.update()).toBe(true);
        cache.acquire(native);
        const upload = recorder.callsOf("texImage2D").at(-1).args;
        // Native canvas readback normalizes the rows before the GL upload.
        expect(builder.isFlipY()).toBe(true);
        expect(ref.flipY).toBe(true);
        expect(Array.from(upload.at(-1))).toEqual([4, 5, 6, 255, 1, 2, 3, 255]);
        // r187 converts in its shader. The native internal format does this on fetch.
        expect(upload[2] === GL.SRGB8_ALPHA8).toBe(
          builder.needsToWorkingColorSpace(ref),
        );
      } finally {
        native.dispose();
      }
    }
  } finally {
    cache.dispose();
    ref.dispose();
  }
});
