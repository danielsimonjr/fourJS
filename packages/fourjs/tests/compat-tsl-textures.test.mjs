import { it, expect } from "vitest";
import { liveTextureCount } from "@fourjs/render";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import * as F from "../src/compat/webgpu.js";
import * as T from "../src/compat/tsl.js";

function bound(colorNode) {
  const view = new F.MeshBasicNodeMaterial({ colorNode });
  try {
    const native = view.native;
    expect(emitShaderGraphGlsl(native.graph).fragment).toBeTruthy();
    expect(emitShaderGraphWgsl(native.graph).code).toBeTruthy();
    return native.reflection.textures.map((entry) =>
      native.getTexture(entry.name),
    );
  } finally {
    view.dispose();
  }
}

it("binds reachable graph images once and borrows author and render target storage", () => {
  const before = liveTextureCount();
  const rgba = new F.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
  const flat = new F.RenderTarget(8, 8),
    volume = new F.RenderTarget3D(4, 4, 4),
    array = new F.WebGLArrayRenderTarget(4, 4, 2),
    cube = new F.WebGLCubeRenderTarget(2);
  const image = T.texture(rgba);
  expect(image.isTextureNode).toBe(true);
  expect(image.value).toBe(rgba);
  const a = T.texture(array.texture);
  expect(
    bound(image.add(image.sample(T.uv())).mul(T.texture(flat.texture))),
  ).toEqual([rgba.native, flat.texture]);
  expect(bound(a.add(a.depth(1)).add(a.depth(T.int(1)).level(0)))).toEqual([
    array.texture.native,
  ]);
  expect(bound(T.textureLoad(array.texture, T.ivec3(1, 2, 0)))).toEqual([
    array.texture.native,
  ]);
  expect(bound(T.textureLevel(rgba, T.uv(), 0))).toEqual([rgba.native]);
  expect(bound(T.textureLoad(rgba, T.ivec2(0, 0)))).toEqual([rgba.native]);
  expect(bound(T.cubeTexture(cube.texture, T.vec3(1, 0, 0)))).toEqual([
    cube.texture.native,
  ]);
  const v = T.texture3D(volume.texture);
  expect(bound(v)).toEqual([volume.texture.native]);
  expect(bound(v.normal(T.vec3(0.5)))).toEqual([volume.texture.native]);
  expect(
    bound(T.texture3DLevel(volume.texture, T.vec3(0.1, 0.2, 0.3), 0)),
  ).toEqual([volume.texture.native]);
  expect(bound(T.texture3DLoad(volume.texture, T.vec3(1, 1, 0)))).toEqual([
    volume.texture.native,
  ]);
  expect(bound(T.vec4(a.size(), T.maxMipLevel(a), 1))).toEqual([
    array.texture.native,
  ]);
  expect(bound(T.vec4(T.textureSize(rgba, 0), T.maxMipLevel(rgba), 1))).toEqual(
    [rgba.native],
  );
  expect(
    !rgba.disposed && !volume.texture.disposed && !cube.texture.disposed,
  ).toBe(true);
  for (const source of [flat, volume, array, cube, rgba]) source.dispose();
  expect(liveTextureCount()).toBe(before);
});

it("rejects invalid sampler combinations and disposed storage while building typed graphs", () => {
  const flat = new F.DataTexture(),
    volume = new F.Data3DTexture(),
    cube = new F.CubeTexture();
  expect(() => T.texture({})).toThrow(/texture/);
  expect(() => T.texture3D(flat)).toThrow(/3D/);
  expect(() => T.cubeTexture(flat)).toThrow(/cube/);
  expect(() => T.texture(flat).depth(0)).toThrow(/array/);
  expect(() => T.texture(flat).normal(T.vec3(0))).toThrow(/3D/);
  expect(() => bound(T.texture(flat, T.vec3(0)))).toThrow(/vec2/);
  expect(() => bound(T.texture3D(volume, T.vec2(0)))).toThrow(/coordinates/);
  expect(() => bound(T.textureLoad(cube, T.vec3(0)))).toThrow(/loads/);
  const stale = T.texture(flat);
  flat.dispose();
  cube.dispose();
  volume.dispose();
  expect(() => bound(stale)).toThrow(/disposed/);
});

it("samples resolved cube depth with the same native cube sampler", () => {
  const depth = new F.CubeDepthTexture();
  try {
    expect(bound(T.cubeTexture(depth, T.vec3(0, 0, 1)))).toEqual([
      depth.native,
    ]);
  } finally {
    depth.dispose();
  }
});
