import { afterEach, expect, it, vi } from "vitest";
import {
  collectSceneLights,
  createSceneLights,
  ShadowAtlasRefresh,
} from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  BasicShadowMap,
  DirectionalLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PointLight,
  Scene,
  SpotLight,
  VSMShadowMap,
  WebGLRenderer,
  WebGLRenderTarget,
  WebGPURenderer,
} from "../src/compat/webgpu.js";

afterEach(() => vi.restoreAllMocks());

// Keep native light collection and atlas ownership. Stub the GPU boundary.
async function device(Renderer, Backend) {
  const proto = Backend.prototype;
  vi.spyOn(proto, "initialize").mockResolvedValue();
  if (Backend === WebglRenderer)
    vi.spyOn(proto, "initialized", "get").mockReturnValue(true);
  vi.spyOn(proto, "capabilities", "get").mockReturnValue({});
  vi.spyOn(proto, "resize").mockImplementation(() => {});
  vi.spyOn(proto, "renderEffect").mockImplementation(() => {});
  vi.spyOn(proto, "dispose").mockImplementation(() => {});
  const render = vi.spyOn(proto, "render");
  const make = () => new Renderer({ canvas: { width: 16, height: 16 } });
  const a = make(),
    b = make();
  await Promise.all([a.init(), b.init()]);
  return { a, b, render };
}

it.each([
  [WebGLRenderer, WebglRenderer],
  [WebGPURenderer, WebgpuRenderer],
])(
  "isolates enabled and disabled %s shadow passes on one scene",
  async (Renderer, Backend) => {
    const { a, b, render } = await device(Renderer, Backend);
    const scene = new Scene(),
      camera = new PerspectiveCamera();
    const group = new Group(),
      sun = new DirectionalLight(),
      point = new PointLight(),
      spot = new SpotLight();
    const surface = new Mesh(undefined, new MeshStandardMaterial());
    surface.castShadow = surface.receiveShadow = true;
    scene.add(group, surface);
    group.add(sun, point, spot);
    for (const light of [sun, point, spot]) {
      light.castShadow = true;
      light.shadow.bias = -0.002;
    }
    const target = new WebGLRenderTarget(16, 16);
    b.setRenderTarget(target);
    const packets = [];
    render.mockImplementation((root) => {
      expect(surface.native.castShadow).toBe(true);
      expect(surface.native.receiveShadow).toBe(true);
      packets.push(collectSceneLights(root, createSceneLights()));
    });
    expect(a.shadowMap).toMatchObject({
      enabled: false,
      autoUpdate: true,
      needsUpdate: false,
      type: PCFShadowMap,
    });
    expect(b.shadowMap).not.toBe(a.shadowMap);
    a.shadowMap.enabled = true;
    a.shadowMap.type = PCFSoftShadowMap;
    expect(a.shadowMap.type).toBe(PCFSoftShadowMap);
    a.render(scene, camera);
    expect(packets[0].shadowTileCount).toBe(8);
    expect(sun.shadow.camera.position.toArray()).toEqual(
      sun.position.toArray(),
    );
    expect(spot.shadow.camera.fov).toBeCloseTo((360 * spot.angle) / Math.PI);
    expect(packets[0].shadowBias).toBe(-0.002);
    expect(packets[0].shadowPunctualParams[1]).toBeCloseTo(-0.002);
    expect(packets[0].shadowPunctualParams[5]).toBeCloseTo(-0.002);
    b.render(scene, camera);
    expect(packets[1].hasShadow).toBe(false);
    expect(packets[1].hasDirectionalLight).toBe(true);
    for (const light of [sun, point, spot]) {
      expect(light.castShadow).toBe(true);
      expect(light.shadow.bias).toBe(-0.002);
    }
    point.castShadow = false;
    spot.visible = false;
    a.render(scene, camera);
    expect(packets[2].shadowTileCount).toBe(1);
    a.shadowMap.enabled = false;
    a.render(scene, camera);
    expect(packets[3].hasShadow).toBe(false);
    expect(point.castShadow).toBe(false);
    expect(spot.castShadow).toBe(true);
    for (const type of [BasicShadowMap, VSMShadowMap, 77])
      expect(() => (a.shadowMap.type = type)).toThrow(/PCFShadowMap/);
    expect(a.shadowMap.type).toBe(PCFSoftShadowMap);
    a.dispose();
    b.dispose();
    target.dispose();
  },
);

it("freezes populated tiles and consumes a manual refresh only on a successful active draw", async () => {
  const { a, b, render } = await device(WebGLRenderer, WebglRenderer);
  const scene = new Scene(),
    camera = new PerspectiveCamera();
  const sun = new DirectionalLight(),
    spot = new SpotLight();
  sun.castShadow = spot.castShadow = true;
  spot.shadow.autoUpdate = false;
  const atlas = new ShadowAtlasRefresh();
  const storage = {},
    retained = [];
  render.mockImplementation((root) => {
    const lights = collectSceneLights(
      root,
      createSceneLights(),
      undefined,
      null,
      atlas.owners,
    );
    if (lights.hasShadow) {
      retained.push(atlas.retained(lights, storage));
      atlas.commit(lights, storage);
    }
  });
  const draw = () => a.render(scene, camera);
  a.shadowMap.needsUpdate = true;
  scene.add(sun, spot);
  draw();
  expect(a.shadowMap.needsUpdate).toBe(true);
  a.shadowMap.enabled = true;
  draw();
  expect(a.shadowMap.needsUpdate).toBe(false);
  draw();
  expect(retained).toEqual([0, 2]);
  a.shadowMap.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  draw();
  expect(retained.at(-1)).toBe(3);
  expect(sun.native.shadow.needsUpdate).toBe(true);
  expect(sun.native.shadow.autoUpdate).toBe(true);
  expect(spot.native.shadow.autoUpdate).toBe(false);
  a.shadowMap.needsUpdate = true;
  draw();
  expect(retained.at(-1)).toBe(2);
  expect(sun.native.shadow.needsUpdate).toBe(false);
  expect(sun.shadow.needsUpdate).toBe(false);
  expect(a.shadowMap.needsUpdate).toBe(false);
  draw();
  expect(retained.at(-1)).toBe(3);
  scene.clear();
  a.shadowMap.needsUpdate = true;
  draw();
  expect(a.shadowMap.needsUpdate).toBe(true);
  a.dispose();
  b.dispose();
});

it("restores pending requests and authored light state when the backend throws", async () => {
  const { a, b, render } = await device(WebGLRenderer, WebglRenderer);
  const scene = new Scene(),
    camera = new PerspectiveCamera();
  const sun = new DirectionalLight();
  scene.add(sun);
  sun.castShadow = true;
  sun.shadow.bias = 0.002;
  sun.shadow.needsUpdate = true;
  a.shadowMap.autoUpdate = false;
  render.mockImplementation(() => {
    expect(sun.native.castShadow).toBe(a.shadowMap.enabled);
    sun.native.shadow.needsUpdate = false;
    throw new Error("GPU unavailable");
  });
  for (const [enabled, pending] of [
    [false, false],
    [true, false],
    [true, true],
  ]) {
    a.shadowMap.enabled = enabled;
    a.shadowMap.needsUpdate = pending;
    expect(() => a.render(scene, camera)).toThrow("GPU unavailable");
    expect(sun.castShadow).toBe(true);
    expect(sun.shadow.bias).toBe(0.002);
    expect(sun.native.shadow.autoUpdate).toBe(true);
    expect(sun.native.shadow.needsUpdate).toBe(true);
    expect(a.shadowMap.needsUpdate).toBe(pending);
  }
  a.dispose();
  b.dispose();
});
