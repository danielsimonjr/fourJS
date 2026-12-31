import { afterEach, expect, it, vi } from "vitest";
import {
  isRenderTargetTexture,
  liveRenderTargetCount,
  liveTextureCount,
  textureMemoryBytes,
} from "@fourjs/render";
import * as F from "../src/compat/three.js";
import * as W from "../src/compat/webgpu.js";

afterEach(() => vi.restoreAllMocks());
const memory = () => [
  liveRenderTargetCount(),
  liveTextureCount(),
  textureMemoryBytes(),
];

it("attaches existing samplers, resizes both buffers, and counts storage once", () => {
  const before = memory();
  const target = new F.WebGLRenderTarget(4, 8);
  const color = target.texture;
  const depth = new F.DepthTexture();
  expect(depth).toBeInstanceOf(F.Texture);
  expect(W.DepthTexture).toBe(F.DepthTexture);
  expect(depth.isDepthTexture).toBe(true);
  expect(depth.format).toBe(F.DepthFormat);
  expect(depth.type).toBe(F.UnsignedIntType);
  expect(depth.compareFunction).toBeNull();
  expect(depth.mapping).toBe(F.UVMapping);
  expect(depth.magFilter).toBe(F.NearestFilter);
  expect(depth.minFilter).toBe(F.NearestFilter);
  expect(depth.flipY || depth.generateMipmaps).toBe(false);
  const material = new F.MeshBasicMaterial({ map: depth });
  const sampler = material.native.map;
  expect(isRenderTargetTexture(sampler)).toBe(true);
  expect(target.depthBuffer).toBe(true);
  expect(target.depthTexture).toBeNull();
  expect(target.native.depthTexture).toBe(false);
  target.depthTexture = depth;
  target.depthTexture = depth;
  expect(target.native.depthTexture).toBe(true);
  expect(target.texture).toBe(color);
  expect(depth.renderTarget).toBe(target);
  expect(depth.image).toMatchObject({ width: 4, height: 8 });
  expect(depth.native).toBe(sampler);
  expect(sampler.renderTarget.format).toBe("rgba16float");
  expect(sampler.renderTarget.filter).toBe("nearest");
  expect(textureMemoryBytes() - before[2]).toBe(4 * 8 * (4 + 4 + 8));
  target.setSize(3, 2);
  expect(depth.native).toBe(sampler);
  expect(depth.native.width).toBe(3);
  expect(sampler.renderTarget.height).toBe(2);
  expect(textureMemoryBytes() - before[2]).toBe(3 * 2 * 16);
  expect(() => target.setSize(8192, 8192)).toThrow();
  expect(target.width).toBe(3);
  expect(depth.width).toBe(3);
  material.dispose();
  expect(depth.disposed).toBe(false);
  target.dispose();
  target.dispose();
  expect(depth.renderTarget).toBeNull();
  expect(depth.disposed).toBe(true);
  expect(sampler.disposed).toBe(true);
  expect(sampler.renderTarget.disposed).toBe(true);
  expect(() => depth.native).toThrow(/disposed/);
  expect(memory()).toEqual(before);
});
it("detaches without destroying borrowed samplers, disallows sharing, and releases the currently attached texture", () => {
  const before = memory();
  const a = new F.DepthTexture(3, 2, F.FloatType),
    b = new F.DepthTexture(9, 2, F.UnsignedShortType);
  const scene = new F.RenderTarget(7, 3, { depthTexture: a });
  const next = new F.RenderTarget(1, 1);
  expect(() => (next.depthTexture = a)).toThrow(/already attached/);
  expect(next.depthTexture).toBeNull();
  expect(() => a.copy(b)).toThrow(/unattached/);
  scene.depthTexture = b;
  expect(a.renderTarget).toBeNull();
  expect(a.disposed).toBe(false);
  next.depthTexture = a;
  expect(a.width).toBe(1);
  b.dispose();
  expect(scene.native.depthTexture).toBe(false);
  expect(scene.depthTexture).toBeNull();
  expect(() => (scene.depthTexture = b)).toThrow(/disposed/);
  scene.dispose();
  next.dispose();
  expect(a.disposed).toBe(true);
  expect(memory()).toEqual(before);
});
it("validates the depth format, limits, feedback state, filters and target compatibility before allocation", () => {
  const before = memory();
  const z = new F.DepthTexture(),
    cube = new F.CubeDepthTexture();
  for (const bad of [
    () => new F.DepthTexture(-1, 1),
    () => new F.DepthTexture(65536, 1),
    () => new F.CubeDepthTexture(2048),
    () => new F.DepthTexture(1, 1, F.HalfFloatType),
    () =>
      new F.DepthTexture(
        1,
        1,
        F.UnsignedIntType,
        F.UVMapping,
        undefined,
        undefined,
        undefined,
        undefined,
        1,
        F.DepthStencilFormat,
      ),
    () => new F.DepthTexture(1, 1, F.FloatType, F.CubeReflectionMapping),
    () => new F.RenderTarget(2, 2, { depthTexture: z, samples: 4 }),
    () => new F.RenderTarget(2, 2, { depthTexture: z, stencilBuffer: true }),
    () => new F.RenderTarget(2, 2, { depthTexture: z, depthBuffer: false }),
    () => new F.RenderTarget(2, 2, { depthTexture: cube }),
    () => new F.WebGLCubeRenderTarget(2, { depthTexture: z }),
    () => z.nativeCube,
    () => z.copy(cube),
    () => cube.copy(z),
  ])
    expect(bad).toThrow();
  z.compareFunction = F.LessCompare;
  expect(() => new F.RenderTarget(2, 2, { depthTexture: z })).toThrow(
    /comparison/,
  );
  z.compareFunction = null;
  z.minFilter = F.LinearFilter;
  expect(() => z.validate()).toThrow(/filters/);
  z.magFilter = F.LinearFilter;
  expect(z.native.renderTarget.filter).toBe("linear");
  z.magFilter = z.minFilter = F.NearestFilter;
  expect(() => z.validate()).toThrow(/before binding/);
  cube.image[2].height = 4;
  expect(() => cube.native).toThrow(/dimensions/);
  cube.dispose();
  z.dispose();
  expect(memory()).toEqual(before);
});
it.each([false, true])(
  "preserves only the descriptor in object and material JSON, with independent copies and no borrowed attachment (cube=%s)",
  (cube) => {
    const before = memory();
    const depth = cube
      ? new F.CubeDepthTexture(2, F.FloatType)
      : new F.DepthTexture(2, 4, F.FloatType);
    const target = cube
      ? new F.WebGLCubeRenderTarget(2, { depthTexture: depth })
      : new F.RenderTarget(2, 4, { depthTexture: depth });
    depth.name = "Scene depth";
    depth.offset.set(0.25, 0.75);
    depth.userData = { source: "camera" };
    const material = cube
      ? new F.MeshStandardMaterial({ envMap: depth })
      : new F.MeshBasicMaterial({ map: depth });
    const role = cube ? "envMap" : "map";
    const mesh = new F.Mesh(new F.PlaneGeometry(), material);
    const json = JSON.parse(JSON.stringify(mesh));
    expect(json.textures[0]).toMatchObject({
      isDepthTexture: true,
      width: 2,
      height: cube ? 2 : 4,
      format: F.DepthFormat,
      type: F.FloatType,
    });
    expect(json.images).toEqual([{ uuid: depth.source.uuid, url: "" }]);
    const result = new F.ObjectLoader().parse(json);
    const surface = new F.MaterialLoader().parse(material.toJSON());
    const clone = depth.clone();
    expect(clone.copy(clone)).toBe(clone);
    expect(clone.source).not.toBe(depth.source);
    for (const copied of [clone, surface[role], result.material[role]]) {
      expect(copied).toBeInstanceOf(depth.constructor);
      expect(copied.renderTarget).toBeNull();
      expect(copied.native.data).toBeNull();
      expect(copied.native).not.toBe(depth.native);
      expect(copied.name).toBe(depth.name);
      expect(copied.offset.toArray()).toEqual([0.25, 0.75]);
      expect(copied.userData).toEqual(depth.userData);
      expect(copied.image).toEqual(depth.image);
      expect(copied.image).not.toBe(depth.image);
      if (cube) {
        expect(copied.images).toHaveLength(6);
        expect(copied.nativeCube.dimension).toBe("cube");
      }
      copied.dispose();
    }
    const invalid = structuredClone(json);
    invalid.images[0].url = {
      width: 1,
      height: 1,
      data: [1, 2, 3, 4],
      type: "Uint8Array",
    };
    expect(() => new F.ObjectLoader().parse(invalid)).toThrow(/pixel data/);
    invalid.images[0].url = "";
    invalid.textures[0].isCubeDepthTexture = true;
    invalid.textures[0].height = 8;
    expect(() => new F.ObjectLoader().parse(invalid)).toThrow(/square/);
    surface.dispose();
    for (const draw of [mesh, result]) {
      draw.geometry.dispose();
      draw.native.dispose();
      draw.material.dispose();
    }
    target.dispose();
    expect(memory()).toEqual(before);
  },
);

it("keeps existing material sampler identities when copying an unbound depth descriptor", () => {
  const before = memory();
  const target = new F.DepthTexture(),
    source = new F.DepthTexture(3, 2);
  const material = new F.MeshBasicMaterial({ map: target });
  const view = material.native.map;
  target.copy(source);
  expect(target.native).toBe(view);
  expect(view.renderTarget.width).toBe(3);
  expect(view.renderTarget.height).toBe(2);
  expect(target.source).not.toBe(source.source);
  source.minFilter = source.magFilter = F.LinearFilter;
  expect(() => target.copy(source)).toThrow(/before binding/);
  expect(target.native).toBe(view);
  target.dispose();
  source.dispose();
  material.dispose();
  expect(memory()).toEqual(before);
});
