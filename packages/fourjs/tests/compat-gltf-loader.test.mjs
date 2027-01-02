import { afterEach, expect, it, vi } from "vitest";
import { createGltfLoader } from "@fourjs/assets";
import {
  boxGeometry,
  exportGeometryGlb,
  liveGeometryCount,
} from "@fourjs/geometry";
import { liveMaterialCount } from "@fourjs/materials";
import { liveTextureCount } from "@fourjs/render";
import { instantiateGltf } from "../src/gltf.js";
import { convertGltf } from "../src/compat/addons/loaders/gltf-scene.js";
import { GLTFLoader } from "../src/compat/addons/loaders/GLTFLoader.js";
import { GLTFExporter } from "../src/compat/addons/exporters/GLTFExporter.js";
import {
  AnimationMixer,
  InterpolateDiscrete,
} from "../src/compat/animation.js";
import { MeshBasicMaterial } from "../src/compat/basic.js";
import {
  PerspectiveCamera,
  OrthographicCamera,
} from "../src/compat/cameras.js";
import { Loader } from "../src/compat/file-loader.js";
import { BufferGeometry } from "../src/compat/geometry.js";
import { LoadingManager } from "../src/compat/loading-manager.js";
import { Mesh } from "../src/compat/mesh.js";
import { Vector3 } from "../src/compat/math.js";
import { Group } from "../src/compat/object3d.js";
import {
  MeshStandardMaterial,
  MeshPhysicalMaterial,
} from "../src/compat/standard.js";
import { DataTexture } from "../src/compat/texture.js";
const bytes = new Float32Array([
  0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 4, 2, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0,
  0, 1, 0, 0, 1,
]);
const dataUri =
  "data:application/octet-stream;base64," +
  Buffer.from(bytes.buffer).toString("base64");
function fixture(uri = dataUri) {
  return {
    asset: { version: "2.0" },
    extras: { frame: 1 },
    buffers: [{ byteLength: bytes.byteLength, uri }],
    bufferViews: [
      [0, 36],
      [36, 8],
      [44, 24],
      [68, 32],
      [100, 24],
    ].map(([byteOffset, byteLength]) => ({
      buffer: 0,
      byteOffset,
      byteLength,
    })),
    accessors: ["VEC3", "SCALAR", "VEC3", "VEC4", "VEC2"].map(
      (type, bufferView) => ({
        bufferView,
        type,
        componentType: 5126,
        count: bufferView === 0 || bufferView === 4 ? 3 : 2,
        ...(bufferView === 0
          ? { min: [0, 0, 0], max: [1, 1, 0] }
          : bufferView === 1
            ? { min: [0], max: [1] }
            : {}),
      }),
    ),
    materials: [
      {
        name: "Violet",
        extras: { coat: 1 },
        doubleSided: true,
        alphaMode: "BLEND",
        pbrMetallicRoughness: {
          baseColorFactor: [0.25, 0.125, 0.75, 0.5],
          metallicFactor: 0.2,
          roughnessFactor: 0.6,
        },
      },
    ],
    meshes: [
      {
        primitives: [
          { attributes: { POSITION: 0, TEXCOORD_0: 4 }, material: 0 },
        ],
      },
    ],
    cameras: [
      {
        type: "perspective",
        perspective: {
          yfov: Math.PI / 4,
          znear: 0.1,
          zfar: 80,
          aspectRatio: 1.5,
        },
      },
      {
        type: "orthographic",
        orthographic: { xmag: 4, ymag: 3, znear: 1, zfar: 90 },
      },
    ],
    nodes: [
      { name: "Triangle", mesh: 0, extras: { note: "Editable" } },
      { name: "Twin", mesh: 0, translation: [3, 1, 0] },
      { name: "Lens", camera: 0 },
      { name: "Ortho", camera: 1 },
    ],
    scenes: [{ nodes: [0, 1, 2, 3], name: "Stage", extras: { label: "Set" } }],
    scene: 0,
    animations: [
      {
        name: "Slide",
        samplers: [
          { input: 1, output: 2 },
          { input: 1, output: 3, interpolation: "STEP" },
          { input: 1, output: 2 },
        ],
        channels: ["translation", "rotation", "scale"].map((path, sampler) => ({
          sampler,
          target: { node: 0, path },
        })),
      },
    ],
  };
}
afterEach(() => vi.unstubAllGlobals());

it("exposes editable, shared native resources and mixer-ready clips with typed cameras", async () => {
  const loader = new GLTFLoader();
  expect(loader).toBeInstanceOf(Loader);
  const result = await loader.parseAsync(JSON.stringify(fixture()));
  const { scene, animations, cameras } = result;
  expect(result.asset.version).toBe("2.0");
  expect(result.userData).toEqual({ frame: 1 });
  expect(scene).toBe(result.scenes[0]);
  expect(scene).toBeInstanceOf(Group);
  expect(scene.userData).toEqual({ label: "Set" });
  expect(scene.name).toBe("Stage");
  const [mesh, other] = scene.children;
  expect(mesh).toBeInstanceOf(Mesh);
  expect(mesh.userData).toEqual({ note: "Editable" });
  expect(mesh.geometry).toBeInstanceOf(BufferGeometry);
  expect(mesh.geometry.getAttribute("position").count).toBe(3);
  expect(mesh.geometry.getAttribute("uv").count).toBe(3);
  expect(mesh.material).toBeInstanceOf(MeshStandardMaterial);
  expect(mesh.material).not.toBeInstanceOf(MeshPhysicalMaterial);
  expect(mesh.material).toMatchObject({
    name: "Violet",
    roughness: 0.6,
    metalness: 0.2,
    opacity: 0.5,
    transparent: true,
    side: 2,
    userData: { coat: 1 },
  });
  expect(mesh.material.color.toArray()).toEqual([0.25, 0.125, 0.75]);
  expect(other.material).toBe(mesh.material);
  expect(other.geometry).toBe(mesh.geometry);
  expect(other.matrixWorld.elements[12]).toBe(3);
  expect(cameras[0]).toBeInstanceOf(PerspectiveCamera);
  expect(cameras[0].fov).toBeCloseTo(45);
  expect(cameras[1]).toBeInstanceOf(OrthographicCamera);
  expect(cameras[1]).toMatchObject({ left: -4, right: 4, top: 3, bottom: -3 });
  expect(animations[0]).toMatchObject({ name: "Slide", duration: 1 });
  expect(animations[0].tracks[1].getInterpolation()).toBe(InterpolateDiscrete);
  const mixer = new AnimationMixer(scene);
  mixer.clipAction(animations[0]).play();
  mixer.update(0.5);
  expect(mesh.position.toArray()).toEqual([2, 1, 0]);
  expect(mesh.quaternion.w).toBeCloseTo(1);
  expect(mesh.scale.toArray()).toEqual([2, 1, 0]);
  const dispose = vi.spyOn(mesh.geometry, "dispose");
  result.dispose();
  result.dispose();
  expect(dispose).toHaveBeenCalledOnce();
});

it.each([false, true])(
  "round trips a loaded animated scene through the compatible exporter (binary %s)",
  async (binary) => {
    const loader = new GLTFLoader();
    const original = await loader.parseAsync(fixture());
    const twin = original.scene.getObjectByName("Twin");
    twin.pivot = new Vector3(1, 2, 0);
    twin.scale.set(2, 3, 1);
    try {
      const output = await new GLTFExporter().parseAsync(original.scene, {
        binary,
        animations: original.animations,
      });
      expect(output instanceof ArrayBuffer).toBe(binary);
      const restored = await loader.parseAsync(output, "");
      try {
        const mesh = restored.scene.getObjectByName("Triangle");
        expect(mesh).toBeInstanceOf(Mesh);
        expect(mesh.geometry.getAttribute("position").count).toBe(3);
        expect(mesh.material.color.toArray()).toEqual([0.25, 0.125, 0.75]);
        expect(mesh.material.opacity).toBeCloseTo(0.5);
        expect(mesh.material.transparent).toBe(true);
        expect(restored.cameras).toHaveLength(2);
        const hinged = restored.scene.getObjectByName("Twin");
        expect(hinged.pivot).toBeInstanceOf(Vector3);
        expect(hinged.pivot.equals(twin.pivot)).toBe(true);
        const payload = hinged.getObjectByProperty("isMesh", true);
        expect(payload.matrixWorld.elements[12]).toBeCloseTo(2);
        expect(payload.matrixWorld.elements[13]).toBeCloseTo(-3);
        expect(restored.animations[0].name).toBe("Slide");
        const mixer = new AnimationMixer(restored.scene);
        mixer.clipAction(restored.animations[0]).play();
        mixer.update(0.5);
        expect(mesh.position.toArray()).toEqual([2, 1, 0]);
        expect(mesh.quaternion.w).toBeCloseTo(1);
      } finally {
        restored.dispose();
      }
    } finally {
      original.dispose();
    }
  },
);

it("accepts embedded GLB ArrayBuffers and byte views with nonzero offsets by callback", async () => {
  const source = boxGeometry();
  const glb = exportGeometryGlb(source, "Cube");
  source.dispose();
  const loader = new GLTFLoader().setMeshoptDecoder({ supported: false });
  const first = await loader.parseAsync(glb);
  expect(first.scene.children[0].geometry.index.count).toBe(36);
  first.dispose();
  const bytes = new Uint8Array(glb.byteLength + 1);
  bytes.set(new Uint8Array(glb), 1);
  const second = await new Promise((resolve, reject) =>
    loader.parse(bytes.subarray(1), "", resolve, reject),
  );
  expect(second.scene.children[0].geometry.getAttribute("normal").count).toBe(
    24,
  );
  second.dispose();
});

it("routes local companion resources through manager URL overrides with balanced loading and credentials", async () => {
  const complete = vi.fn(),
    progress = vi.fn(),
    errors = vi.fn();
  const manager = new LoadingManager(complete, progress, errors);
  manager.setURLModifier((url) =>
    url === "local/triangle.bin" ? "memory:mesh" : url,
  );
  const fetch = vi.fn(
    async (url) =>
      new Response(
        url === "memory:mesh"
          ? bytes.buffer
          : JSON.stringify(fixture("triangle.bin")),
      ),
  );
  vi.stubGlobal("fetch", fetch);
  const loader = new GLTFLoader(manager)
    .setPath("models/")
    .setResourcePath("local/")
    .setWithCredentials(true)
    .setRequestHeader({ "X-File": "okay" });
  const report = vi.fn();
  const model = await loader.loadAsync("scene.gltf", report);
  expect(fetch.mock.calls.map((call) => call[0])).toEqual([
    "models/scene.gltf",
    "memory:mesh",
  ]);
  expect(fetch.mock.calls[1][1]).toMatchObject({
    credentials: "include",
    headers: { "X-File": "okay" },
  });
  expect(report).toHaveBeenCalled();
  expect(complete).toHaveBeenCalledOnce();
  expect(progress).toHaveBeenLastCalledWith("models/scene.gltf", 2, 2);
  expect(errors).not.toHaveBeenCalled();
  model.dispose();
  loader.setResourcePath("");
  const parsed = await loader.parseAsync(
    JSON.stringify(fixture("triangle.bin")),
    "local/",
  );
  expect(fetch.mock.calls.at(-1)[0]).toBe("memory:mesh");
  parsed.dispose();
  manager.setURLModifier((url) => {
    if (url === "models/scene.gltf") return "blob:scene";
    if (url === "models/triangle.bin") return "memory:mesh";
    throw new Error("Unexpected path " + url);
  });
  const rewritten = await loader.loadAsync("scene.gltf");
  expect(fetch.mock.calls.slice(-2).map(([url]) => url)).toEqual([
    "blob:scene",
    "memory:mesh",
  ]);
  rewritten.dispose();
});

it("refuses untrusted absolute companion URIs, malformed input and unavailable buffers", async () => {
  const errors = vi.fn();
  const loader = new GLTFLoader(
    new LoadingManager(undefined, undefined, errors),
  );
  const fetch = vi.fn(async () => new Response("", { status: 404 }));
  vi.stubGlobal("fetch", fetch);
  await expect(
    loader.parseAsync(" ".repeat(64 * 1024 * 1024 + 1)),
  ).rejects.toThrow(/byte limit/);
  await expect(
    loader.parseAsync(JSON.stringify(fixture("https://example.invalid/a.bin"))),
  ).rejects.toThrow(/absolute/);
  expect(fetch).not.toHaveBeenCalled();
  await expect(
    loader.parseAsync(JSON.stringify(fixture("missing.bin")), "data/"),
  ).rejects.toThrow(/missing.bin/);
  expect(errors).toHaveBeenCalledWith("data/missing.bin");
  await expect(
    new Promise((resolve, reject) =>
      loader.parse("not json", "", resolve, reject),
    ),
  ).rejects.toThrow();
  await expect(
    loader.parseAsync('{"asset":{"version":"2.0"}}'),
  ).rejects.toThrow(/scene/);
  const invalid = fixture();
  invalid.meshes[0].primitives[0].mode = 7;
  await expect(loader.parseAsync(JSON.stringify(invalid))).rejects.toThrow(
    /primitive mode 7/,
  );
  const outside = fixture();
  outside.scenes[0].nodes = [1];
  await expect(loader.parseAsync(JSON.stringify(outside))).rejects.toThrow(
    /outside/,
  );
  const cubic = fixture();
  // The same 72 bytes are a valid six-vector Hermite sampler (two keys).
  cubic.bufferViews.push({ buffer: 0, byteLength: 72 });
  cubic.accessors.push({
    bufferView: 5,
    componentType: 5126,
    count: 6,
    type: "VEC3",
  });
  cubic.animations[0].samplers[0] = {
    input: 1,
    output: 5,
    interpolation: "CUBICSPLINE",
  };
  await expect(loader.parseAsync(JSON.stringify(cubic))).rejects.toThrow(
    /CUBICSPLINE/,
  );
});

it("aborts parsing of external companions and supports retry", async () => {
  let started;
  const pending = new Promise((resolve) => (started = resolve));
  vi.stubGlobal(
    "fetch",
    (_, options) =>
      new Promise((_, reject) => {
        options.signal.addEventListener("abort", () =>
          reject(new Error("Canceled")),
        );
        started();
      }),
  );
  const reader = new GLTFLoader();
  const first = reader.parseAsync(
    JSON.stringify(fixture("triangle.bin")),
    "local/",
  );
  await pending;
  expect(reader.abort()).toBe(reader);
  await expect(first).rejects.toThrow();
  const retried = await reader.parseAsync(JSON.stringify(fixture()));
  retried.dispose();
});

it("builds unlit and physical surfaces, preserves alpha masks and populates punctual lights", async () => {
  const doc = fixture();
  doc.extensionsUsed = [
    "KHR_materials_unlit",
    "KHR_materials_clearcoat",
    "KHR_lights_punctual",
  ];
  doc.extensions = {
    KHR_lights_punctual: {
      lights: ["point", "spot", "directional"].map((type) => ({
        type,
        color: [1, 0, 0],
        intensity: 3,
      })),
    },
  };
  doc.materials[0].extensions = { KHR_materials_unlit: {} };
  doc.materials.push({
    alphaMode: "MASK",
    alphaCutoff: 0.3,
    extensions: { KHR_materials_clearcoat: { clearcoatFactor: 0.75 } },
  });
  doc.meshes.push({
    primitives: [{ attributes: { POSITION: 0 }, material: 1 }],
  });
  doc.nodes[1].mesh = 1;
  for (let light = 0; light < 3; light++)
    doc.scenes[0].nodes.push(
      doc.nodes.push({ extensions: { KHR_lights_punctual: { light } } }) - 1,
    );
  const result = await new GLTFLoader().parseAsync(JSON.stringify(doc));
  const [a, b] = result.scene.children;
  expect(a.material).toBeInstanceOf(MeshBasicMaterial);
  expect(b.material).toBeInstanceOf(MeshPhysicalMaterial);
  expect(b.material.clearcoat).toBeCloseTo(0.75);
  expect(b.material.alphaTest).toBeCloseTo(0.3);
  const lights = [];
  result.scene.traverse((node) => {
    if (node.isLight) lights.push(node);
  });
  expect(lights.map((l) => l.type)).toEqual([
    "PointLight",
    "SpotLight",
    "DirectionalLight",
  ]);
  expect(lights.map((l) => l.intensity)).toEqual([3, 3, 3]);
  expect(lights[1].target.position.z).toBe(-1);
  result.dispose();
});

function textured() {
  const doc = fixture();
  doc.images = [
    {
      uri: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    },
  ];
  doc.textures = [{ source: 0 }];
  doc.extensionsUsed = ["KHR_texture_transform"];
  doc.materials[0].pbrMetallicRoughness.baseColorTexture = {
    index: 0,
    extensions: { KHR_texture_transform: { offset: [0.25, 0.5] } },
  };
  doc.materials[0].emissiveTexture = { index: 0 };
  return JSON.stringify(doc);
}
it("keeps decoded, transformed texture pixels valid after the manager releases the source asset", async () => {
  const data = Uint8Array.of(124, 85, 25, 255);
  const loader = new GLTFLoader().setTextureDecoder(() => ({
    width: 1,
    height: 1,
    data,
  }));
  const result = await loader.parseAsync(textured());
  const { material } = result.scene.children[0];
  expect(material.map).toBeInstanceOf(DataTexture);
  expect(material.map.image.data).toEqual(data);
  expect(material.native.emissiveMap.source.data).toEqual(data);
  expect(material.map.matrix.elements[6]).toBeCloseTo(0.25);
  const native = material.map.native;
  result.dispose();
  expect(native.disposed).toBe(true);
});
it("uses the first scene without a default and preserves sampler and PBR data", async () => {
  const doc = JSON.parse(textured());
  delete doc.scene;
  doc.extensionsUsed = ["KHR_materials_sheen"];
  doc.samplers = [
    { wrapS: 33071, wrapT: 33648, magFilter: 9728, minFilter: 9987 },
  ];
  doc.textures[0].sampler = 0;
  const material = doc.materials[0];
  material.extensions = {
    KHR_materials_sheen: { sheenColorFactor: [0.5, 0, 0] },
  };
  delete material.emissiveTexture;
  delete material.pbrMetallicRoughness.baseColorTexture;
  material.pbrMetallicRoughness.metallicRoughnessTexture = { index: 0 };
  const loaded = await new GLTFLoader()
    .setTextureDecoder(() => ({
      width: 1,
      height: 1,
      data: Uint8Array.of(0, 64, 255, 255),
    }))
    .parseAsync(JSON.stringify(doc));
  const surface = loaded.scene.children[0].material;
  expect(surface.sheen).toBe(1);
  expect(surface.native.metalRoughnessMap.source).toMatchObject({
    wrapS: "clamp-to-edge",
    wrapT: "mirrored-repeat",
    filter: "nearest",
    minFilter: "linear-mipmap-linear",
  });
  loaded.dispose();
});
it("checks image headers before canvas readback and closes browser bitmaps", async () => {
  const loader = new GLTFLoader();
  await expect(loader.parseAsync(textured())).rejects.toThrow();
  const close = vi.fn();
  const bitmap = { width: 1, height: 2, close };
  vi.stubGlobal("createImageBitmap", async () => bitmap);
  let context = null;
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        return context;
      }
    },
  );
  await expect(loader.parseAsync(textured())).rejects.toThrow();
  bitmap.height = 1;
  await expect(loader.parseAsync(textured())).rejects.toThrow();
  context = {
    drawImage: vi.fn(),
    getImageData: () => ({ data: Uint8ClampedArray.of(64, 16, 0, 255) }),
  };
  const result = await loader.parseAsync(textured());
  expect(result.scene.children[0].material.map.image.data[0]).toBe(64);
  expect(close).toHaveBeenCalledTimes(3);
  result.dispose();
});

function liveResources() {
  return [liveGeometryCount(), liveMaterialCount(), liveTextureCount()];
}

const decodeTexture = () => ({
  width: 1,
  height: 1,
  data: Uint8Array.of(1, 2, 3, 255),
});

it("reclaims decoded textures, unused geometry and generated surfaces on success and after partial conversion", async () => {
  const before = liveResources();
  const doc = JSON.parse(textured());
  doc.meshes.push({ primitives: [{ attributes: { POSITION: 0 } }] });
  doc.nodes.push({ mesh: 1 });
  const loader = new GLTFLoader().setTextureDecoder(decodeTexture);
  const result = await loader.parseAsync(doc);
  expect(result.scene.children[0].material.map.native.disposed).toBe(false);
  result.dispose();
  result.dispose();
  expect(liveResources()).toEqual(before);
  doc.scenes[0].nodes = [1];
  await expect(loader.parseAsync(doc)).rejects.toThrow(/outside/);
  expect(liveResources()).toEqual(before);
});

it("keeps editable buffers independent across documents and native instances of one asset", async () => {
  const before = liveResources();
  const asset = await createGltfLoader({ decodeTexture }).load(
    new Response(textured()),
    "shared.gltf",
  );
  const original = instantiateGltf(asset);
  const first = convertGltf(asset);
  const second = convertGltf(asset);
  const a = first.scene.children[0];
  const b = second.scene.children[0];
  const buffer = b.geometry.native;
  const source = original.nodes[0].bindGeometry;
  expect(a.geometry.native).not.toBe(buffer);
  expect(buffer).not.toBe(source);
  expect(a.geometry).toBe(first.scene.children[1].geometry);
  first.dispose();
  expect(buffer.disposed).toBe(false);
  expect(b.material.map.native.disposed).toBe(false);
  expect(b.geometry.getAttribute("position").count).toBe(3);
  second.dispose();
  expect(buffer.disposed).toBe(true);
  expect(source.disposed).toBe(false);
  expect(original.materials[0].map.disposed).toBe(false);
  original.dispose();
  asset.dispose();
  expect(liveResources()).toEqual(before);
});

it("releases the decoded glTF scene when canceled just before delivery", async () => {
  const before = liveResources();
  const reader = new GLTFLoader().setTextureDecoder(decodeTexture);
  const result = await reader.parseAsync(textured());
  vi.spyOn(reader, "fetchAndParse").mockImplementationOnce(async () => {
    reader.abort();
    return result;
  });
  await expect(reader.loadAsync("late.gltf")).rejects.toThrow(/abort/i);
  expect(liveResources()).toEqual(before);
});
