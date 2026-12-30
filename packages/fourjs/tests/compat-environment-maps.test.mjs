import { afterEach, expect, it, vi } from "vitest";
import {
  getCubeBackgroundSettings,
  getEnvironmentLight,
  getEnvironmentIntensity,
  getSceneTextureBackground,
} from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Color,
  CubeTexture,
  CubeTextureLoader,
  CubeReflectionMapping,
  CubeRefractionMapping,
  DataTexture,
  EquirectangularReflectionMapping,
  EquirectangularRefractionMapping,
  LinearSRGBColorSpace,
  LoadingManager,
  MeshBasicMaterial,
  MeshStandardMaterial,
  ObjectLoader,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Texture,
  UVMapping,
  Vector3,
  WebGLRenderer,
  WebGPURenderer,
} from "../src/compat/webgpu.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function face(index, size = 2) {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = index * 10 + i;
    data[i * 4 + 3] = 255;
  }
  return { data, width: size, height: size };
}
function images() {
  return Array.from({ length: 6 }, (_, i) => face(i));
}
function red(texture) {
  return Array.from(texture.data.filter((_, i) => i % 4 === 0));
}

it("adapts left-handed face order, rows and sampler changes on a stable native identity", () => {
  const faces = images();
  const data = new DataTexture(faces[0].data, 2, 2);
  faces[0] = data;
  const cube = new CubeTexture(faces);
  expect(cube.isTexture && cube.isCubeTexture).toBe(true);
  expect(cube.mapping).toBe(CubeReflectionMapping);
  expect(cube.flipY).toBe(false);
  expect(cube.images).toBe(cube.image);
  expect(cube.source.getSize(new Vector3()).toArray()).toEqual([2, 2, 0]);
  const native = cube.native;
  expect(native.dimension).toBe("cube");
  expect(native.depth).toBe(6);
  expect(red(native)).toEqual([
    11, 10, 13, 12, 1, 0, 3, 2, 21, 20, 23, 22, 31, 30, 33, 32, 41, 40, 43, 42,
    51, 50, 53, 52,
  ]);
  const copy = cube.clone();
  expect(copy.source).toBe(cube.source);
  expect(copy.native).not.toBe(native);
  cube.mapping = CubeRefractionMapping;
  cube.flipY = true;
  cube.colorSpace = SRGBColorSpace;
  cube.needsUpdate = true;
  expect(cube.native).toBe(native);
  expect(native.colorSpace).toBe("srgb");
  expect(red(native).slice(0, 4)).toEqual([13, 12, 11, 10]);
  cube.dispose();
  expect(native.disposed).toBe(true);
  expect(copy.native.disposed).toBe(false);
  expect(data.native.disposed).toBe(false);
  copy.dispose();
  data.dispose();
});

it("bounds aggregate readback and rejects invalid face arrays before replacing a live upload", () => {
  const cube = new CubeTexture();
  const native = cube.native;
  expect(cube.width).toBe(0);
  expect(cube.nativeCube).toBeNull();
  cube.images = images();
  cube.needsUpdate = true;
  const pixels = native.data;
  cube.images = images().slice(1);
  expect(() => (cube.needsUpdate = true)).toThrow(/six/);
  cube.images = images();
  cube.images[3] = face(1, 1);
  expect(() => cube.validate()).toThrow(/squares/);
  cube.images = Array(6).fill({ width: 2048, height: 2048 });
  expect(() => cube.validate()).toThrow(/64 MiB/);
  expect(() => cube.source.toJSON()).toThrow(/64 MiB/);
  expect(native.data).toBe(pixels);
  cube.images = images();
  cube.mapping = UVMapping;
  expect(() => cube.validate()).toThrow(/mapping/);
  cube.image = null;
  expect(() => cube.images).toThrow(/array/);
  expect(() => new Texture(images()).validate()).toThrow(/CubeTexture/);
  expect(() => new Texture(null, CubeReflectionMapping).validate()).toThrow(
    /mapping/,
  );
  cube.dispose();
});

it("round trips shared embedded scene maps without following external image references", () => {
  const scene = new Scene();
  const cube = new CubeTexture(images());
  scene.background = scene.environment = cube;
  scene.backgroundIntensity = 0.6;
  scene.environmentIntensity = 0.7;
  scene.environmentRotation.set(0.2, 0.3, 0.4, "YXZ");
  const json = JSON.parse(JSON.stringify(scene));
  expect(json.textures).toHaveLength(1);
  expect(json.images).toHaveLength(1);
  expect(json.images[0].url).toHaveLength(6);
  const loader = new ObjectLoader();
  const restored = loader.parse(json);
  expect(restored.background).toBe(restored.environment);
  expect(restored.environment).toBeInstanceOf(CubeTexture);
  expect(restored.environment.native.data).toEqual(cube.native.data);
  expect(restored.environmentRotation.toArray()).toEqual(
    scene.environmentRotation.toArray(),
  );
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const mutate of [
    (data) => data.images[0].url.pop(),
    (data) => (data.images[0].url[0] = "external.png"),
    (data) => (data.images[0].url[1].width = 4),
    (data) =>
      Object.assign(data.images[0].url[1], { width: 2048, height: 2048 }),
    (data) => (data.textures[0].mapping = UVMapping),
    (data) => (data.object.backgroundBlurriness = 2),
    (data) => (data.object.environmentIntensity = -1),
    (data) => (data.object.background = "unknown"),
  ]) {
    const bad = structuredClone(json);
    mutate(bad);
    expect(() => loader.parse(bad)).toThrow();
  }
  expect(fetch).not.toHaveBeenCalled();
  expect(scene.clone().background).toBe(cube);
  for (const Constructor of [MeshBasicMaterial, MeshStandardMaterial]) {
    const material = new Constructor();
    expect(() => (material.map = cube)).toThrow(/UV/);
    expect(material.map).toBeNull();
    material.dispose();
  }
  restored.environment.dispose();
  cube.dispose();
});

function panorama() {
  const map = new DataTexture(new Uint8Array(8 * 4).fill(128), 4, 2);
  map.mapping = EquirectangularReflectionMapping;
  map.colorSpace = SRGBColorSpace;
  return map;
}

it("authors a complete GGX chain for mipmapped panorama uploads", () => {
  const map = new Texture(face(1, 4), EquirectangularReflectionMapping);
  const cube = map.nativeCube;
  expect(cube.width).toBe(4);
  expect(cube.radianceMips.map((level) => level.byteLength)).toEqual([
    2 * 2 * 6 * 8,
    6 * 8,
  ]);
  expect(map.nativeCube).toBe(cube);
  map.dispose();
  expect(cube.disposed).toBe(true);
});

it("retains panorama mapping and rejects screen maps for image-based lighting", () => {
  const scene = new Scene();
  scene.environment = panorama();
  const loader = new ObjectLoader();
  const json = scene.toJSON();
  const restored = loader.parse(json);
  expect(restored.environment.mapping).toBe(EquirectangularReflectionMapping);
  const map = restored.environment;
  expect(map.nativeCube.format).toBe("rgba16float");
  const old = map.nativeCube;
  map.native.markDirty();
  expect(map.nativeCube).not.toBe(old);
  expect(old.disposed).toBe(true);
  map.mapping = EquirectangularRefractionMapping;
  map.validate();
  map.dispose();
  scene.environment.dispose();
  expect(map.nativeCube).toBeNull();
  json.textures[0].mapping = UVMapping;
  expect(() => loader.parse(json)).toThrow(/equirectangular/);
  expect(() => new Texture().nativeCube).toThrow(/mapping/);
});

it.each([
  [WebGLRenderer, WebglRenderer],
  [WebGPURenderer, WebgpuRenderer],
])(
  "binds independent screen, cube and panorama sources on %s",
  async (Renderer, Backend) => {
    // Mock only the device boundary, retaining native scene state and textures.
    const backend = Backend.prototype;
    vi.spyOn(backend, "initialize").mockResolvedValue();
    if (Backend === WebglRenderer)
      vi.spyOn(backend, "initialized", "get").mockReturnValue(true);
    vi.spyOn(backend, "resize").mockImplementation(() => {});
    const draw = vi.spyOn(backend, "render").mockImplementation(() => {});
    vi.spyOn(backend, "dispose").mockImplementation(() => {});
    const renderer = new Renderer({
      canvas: {
        width: 4,
        height: 4,
        style: {},
        getContext() {
          return null;
        },
      },
    });
    await renderer.init();
    renderer.outputColorSpace = LinearSRGBColorSpace;
    const scene = new Scene(),
      camera = new PerspectiveCamera();
    const cube = new CubeTexture(images()),
      screen = new DataTexture(new Uint8Array(4));
    screen.offset.set(0.25, 0.5);
    scene.background = screen;
    scene.environment = cube;
    scene.backgroundIntensity = 0.6;
    scene.environmentIntensity = 1.2;
    scene.backgroundBlurriness = 0.3;
    scene.environmentRotation.set(0, 1, 0, "ZXY");
    scene.backgroundRotation.set(0.5, 0, 0);
    renderer.render(scene, camera);
    const root = draw.mock.calls[0][0];
    expect(getSceneTextureBackground(root).texture).toBe(screen.native);
    expect(getSceneTextureBackground(root).transform.elements[12]).toBe(0.25);
    expect(getEnvironmentLight(root).texture).toBe(cube.native);
    expect(getEnvironmentLight(root).rotation.order).toBe("ZXY");
    expect(getEnvironmentLight(root).intensity).toBe(1.2);
    const map = panorama();
    scene.environment = scene.background = map;
    renderer.render(scene, camera);
    const derived = getCubeBackgroundSettings(root).texture;
    expect(getSceneTextureBackground(root)).toBeUndefined();
    expect(getCubeBackgroundSettings(root)).toMatchObject({
      intensity: 0.6,
      blurriness: 0.3,
      rotation: { x: 0.5 },
    });
    expect(getEnvironmentLight(root).texture).toBe(derived);
    renderer.render(scene, camera);
    expect(getEnvironmentLight(root).texture).toBe(derived);
    map.needsUpdate = true;
    expect(derived.disposed).toBe(true);
    renderer.render(scene, camera);
    const updated = getEnvironmentLight(root).texture;
    expect(updated).not.toBe(derived);
    map.dispose();
    renderer.render(scene, camera);
    expect(updated.disposed).toBe(true);
    expect(getEnvironmentLight(root)).toBeUndefined();
    expect(getCubeBackgroundSettings(root)).toBeUndefined();
    scene.background = cube;
    scene.environment = null;
    renderer.render(scene, camera);
    expect(getCubeBackgroundSettings(root).texture).toBe(cube.native);
    expect(getEnvironmentIntensity(root)).toBe(1.2);
    scene.background = new Color(0xff0000);
    renderer.render(scene, camera);
    expect(getCubeBackgroundSettings(root)).toBeUndefined();
    expect(draw.mock.calls.at(-1)[1][0].clearColor).toEqual([1, 0, 0, 1]);
    renderer.dispose();
    scene.dispose();
    expect(cube.native.disposed).toBe(false);
    expect(screen.native.disposed).toBe(false);
    cube.dispose();
    screen.dispose();
  },
);

const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2NgYGAAAAAEAAEnNCcKAAAAAElFTkSuQmCC";
const urls = ["px", "nx", "py", "ny", "pz", "nz"];
function pictures() {
  const images = [];
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = 1;
      naturalHeight = 1;
      width = 1;
      height = 1;
      data = new Uint8Array([images.length, 1, 2, 255]);
      constructor() {
        images.push(this);
      }
      async decode() {
        expect(this.src).toMatch(/^blob:/);
      }
    },
  );
  return images;
}

it("keeps placeholder identity and resolves all six manager paths before publishing", async () => {
  const images = pictures();
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const end = vi.fn(),
    progress = vi.fn(),
    resolve = vi.fn(() => png);
  const manager = new LoadingManager(end).setURLModifier(resolve);
  const loader = new CubeTextureLoader(manager)
    .setPath("sky/")
    .setCrossOrigin("use-credentials");
  let cube, initial;
  const result = await new Promise((ok, fail) => {
    cube = loader.load(urls, ok, progress, fail);
    initial = cube.native;
    expect(cube.images).toEqual([]);
  });
  expect(resolve.mock.calls.map(([url]) => url)).toEqual(
    urls.map((url) => "sky/" + url),
  );
  expect(end).toHaveBeenCalledOnce();
  expect(progress).toHaveBeenCalled();
  expect(revoke).toHaveBeenCalledTimes(6);
  expect(result).toBe(cube);
  expect(cube.version).toBe(1);
  expect(cube.images).toEqual(images);
  expect(cube.images[0].crossOrigin).toBe("use-credentials");
  expect(cube.native).toBe(initial);
  expect(cube.native.colorSpace).toBe("srgb");
  expect(red(cube.native)).toEqual([1, 0, 2, 3, 4, 5]);
  cube.dispose();
  const retry = await loader.loadAsync(urls);
  expect(retry.native.dimension).toBe("cube");
  retry.dispose();
});

it("fails malformed and aborted face groups once and leaves no partial texture", async () => {
  const images = pictures();
  const finish = vi.fn(),
    manager = new LoadingManager(finish).setURLModifier(() => png);
  const loader = new CubeTextureLoader(manager);
  for (const bad of ["one URL", [], urls.slice(1), Array(6)])
    await expect(loader.loadAsync(bad)).rejects.toThrow(/six/);
  const done = vi.fn();
  const fail = vi.fn();
  const aborted = loader.load(urls, done, undefined, fail);
  loader.abort();
  await vi.waitFor(() => expect(finish).toHaveBeenCalledOnce());
  expect(done).not.toHaveBeenCalled();
  expect(fail).toHaveBeenCalledOnce();
  expect(aborted.images).toEqual([]);
  expect(aborted.version).toBe(0);
  aborted.dispose();
  const pending = loader.loadAsync(urls);
  images.at(-1).naturalHeight = 2;
  await expect(pending).rejects.toThrow();
  await vi.waitFor(() => expect(finish).toHaveBeenCalledTimes(2));
  expect(images.every((image) => !image.src)).toBe(true);
  manager.setURLModifier((name) =>
    name === "nx" ? "data:image/png,invalid" : png,
  );
  await expect(loader.loadAsync(urls)).rejects.toThrow();
  await vi.waitFor(() => expect(finish).toHaveBeenCalledTimes(3));
  expect(images.every((image) => !image.src)).toBe(true);
});

it("rejects non-square and over-budget image headers before browser decoding", async () => {
  const images = pictures();
  const bytes = Uint8Array.from(atob(png.split(",")[1]), (c) =>
    c.charCodeAt(0),
  );
  const loader = new CubeTextureLoader(
    new LoadingManager().setURLModifier(
      () => "data:image/png;base64," + btoa(String.fromCharCode(...bytes)),
    ),
  );
  const headers = new DataView(bytes.buffer);
  for (const [width, height] of [
    [2, 1],
    [2048, 2048],
  ]) {
    headers.setUint32(16, width);
    headers.setUint32(20, height);
    await expect(loader.loadAsync(urls)).rejects.toThrow();
  }
  expect(images.every((image) => !image.src)).toBe(true);
});
