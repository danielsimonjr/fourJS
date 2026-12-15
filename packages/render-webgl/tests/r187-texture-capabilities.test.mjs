import { expect, it, vi } from "vitest";
import { WebGLBackend, WebGLCapabilities } from "three/webgpu";
import {
  WebGLUtils,
  RGBA_BPTC_Format,
  SRGBColorSpace,
  LinearSRGBColorSpace,
} from "three";
import { Texture } from "@fourjs/render";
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
