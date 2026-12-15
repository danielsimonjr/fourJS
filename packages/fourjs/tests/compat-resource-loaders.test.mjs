import { afterEach, expect, it, vi } from "vitest";
import * as T from "three";
import { PLYLoader as ThreePLY } from "three/addons/loaders/PLYLoader.js";
import { PLYLoader } from "../src/compat/addons/loaders/PLYLoader.js";
import { XYZLoader } from "../src/compat/addons/loaders/XYZLoader.js";
import {
  ObjectLoader,
  AnimationLoader,
  BufferGeometryLoader,
} from "../src/compat/loaders.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([
  [ObjectLoader, '{"object":{"type":"Group"}}'],
  [XYZLoader, "1 2 3"],
])(
  "reports known and streaming byte lengths through %s",
  async (Loader, content) => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(content, {
          headers: { "content-length": String(content.length) },
        }),
      )
      .mockResolvedValueOnce(new Response(content));
    vi.stubGlobal("fetch", request);
    const loader = new Loader()
      .setPath("assets/")
      .setRequestHeader({ Accept: "*/*" })
      .setWithCredentials(true);
    const progress = vi.fn();
    const first = await new Promise((resolve, reject) =>
      loader.load("model", resolve, progress, reject),
    );
    expect(request).toHaveBeenCalledWith(
      "assets/model",
      expect.objectContaining({
        headers: { Accept: "*/*" },
        credentials: "include",
      }),
    );
    expect(progress).toHaveBeenLastCalledWith({
      loaded: content.length,
      total: content.length,
      lengthComputable: true,
    });
    const second = await loader.loadAsync("stream", progress);
    expect(progress).toHaveBeenLastCalledWith({
      loaded: content.length,
      total: 0,
      lengthComputable: false,
    });
    first.dispose?.();
    second.dispose?.();
  },
);

it.each([ObjectLoader, XYZLoader])(
  "sends %s failures to a callback or the default error reporter",
  async (Loader) => {
    const loader = new Loader(),
      url = "data:text/plain,broken";
    const error = await new Promise((resolve, reject) =>
      loader.load(url, reject, undefined, resolve),
    );
    expect(error).toBeInstanceOf(Error);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    loader.load(url, () => {
      throw new Error("unexpected success");
    });
    await vi.waitFor(() => expect(logged).toHaveBeenCalledOnce());
    expect(logged.mock.calls[0][0].message).toBe(error.message);
  },
);
it("cancels concurrent JSON transfers and balances manager lifecycle events", async () => {
  const manager = new T.LoadingManager();
  manager.onError = vi.fn();
  manager.onProgress = vi.fn();
  const loader = new ObjectLoader(manager);
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (_, { signal }) =>
        new Promise((resolve, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason)),
        ),
    ),
  );
  const reads = ["first", "second"].map((key) => loader.loadAsync(key));
  expect(loader.abort()).toBe(loader);
  expect((await Promise.allSettled(reads)).map((item) => item.status)).toEqual([
    "rejected",
    "rejected",
  ]);
  expect(manager.onError).toHaveBeenCalledTimes(2);
  expect(manager.onProgress).toHaveBeenLastCalledWith(expect.any(String), 2, 2);
});

it("projects scalar and vector PLY properties and refuses aliases that overwrite a built-in stream", () => {
  const text = `ply
format ascii 1.0
element vertex 1
property float x
property float y
property float z
property float size
end_header
1 2 3 4
`;
  const fields = {
    weight: ["size"],
    axis: ["x", "y", "z"],
    sample: ["x", "y", "z", "size"],
  };
  const result = new PLYLoader()
    .setCustomPropertyNameMapping(fields)
    .parse(text);
  const reference = new ThreePLY();
  reference.setCustomPropertyNameMapping(fields);
  const expected = reference.parse(text);
  for (const name of Object.keys(fields))
    expect(result.getAttribute(name).array).toEqual(
      expected.getAttribute(name).array,
    );
  expect([...result.native.getAttribute("sample").array]).toEqual([1, 2, 3, 4]);
  result.dispose();
  expected.dispose();
  for (const mapping of [
    { position: ["x"] },
    { oversized: ["x", "y", "z", "size", "x"] },
  ]) {
    expect(() =>
      new PLYLoader().setCustomPropertyNameMapping(mapping).parse(text),
    ).toThrow(/custom PLY property/);
  }
});

it("imports compact transform records, named fog defaults, area lights and default cameras", () => {
  const scene = new ObjectLoader().parse({
    object: {
      type: "Scene",
      fog: { type: "Fog", color: 0x556677, near: 1, far: 8 },
      children: [
        {
          type: "Group",
          position: [2, 3, 4],
          rotation: [0, Math.PI / 2, 0, "XYZ"],
          scale: [1, 2, 3],
          userData: { part: "left" },
        },
        {
          type: "RectAreaLight",
          quaternion: [0, 0, 1, 0],
          width: 3,
          height: 2,
          intensity: 1.5,
        },
        { type: "PerspectiveCamera" },
        { type: "OrthographicCamera" },
        { type: "DirectionalLight", shadow: { bias: 0.003 } },
      ],
    },
  });
  const [part, area, perspective, ortho, light] = scene.children;
  expect(part.position.toArray()).toEqual([2, 3, 4]);
  expect(part.quaternion.y).toBeCloseTo(Math.SQRT1_2);
  expect(part.scale.toArray()).toEqual([1, 2, 3]);
  expect(part.userData.part).toBe("left");
  expect(area.quaternion.z).toBe(1);
  expect([area.width, area.height]).toEqual([3, 2]);
  expect(perspective.fov).toBe(50);
  expect(ortho.left).toBe(-1);
  expect(light.shadow.bias).toBeCloseTo(0.003);
  expect(scene.fog.name).toBe("");
});

function minimalMesh() {
  return {
    object: { type: "Mesh", geometry: "g", material: "m" },
    geometries: [{ type: "PlaneGeometry", uuid: "g" }],
    materials: [
      {
        type: "MeshPhysicalMaterial",
        uuid: "m",
        attenuationDistance: 3,
        map: "t",
      },
    ],
    textures: [{ uuid: "t", image: "i" }],
    images: [
      {
        uuid: "i",
        url: { type: "Uint8Array", data: [1, 2, 3, 255], width: 1, height: 1 },
      },
    ],
  };
}
it("preserves physical attenuation with omitted sampler and primitive options", () => {
  const mesh = new ObjectLoader().parse(minimalMesh());
  expect(mesh.material.attenuationDistance).toBe(3);
  expect(mesh.material.map.native.source.data).toEqual(
    new Uint8Array([1, 2, 3, 255]),
  );
  expect(mesh.geometry.name).toBe("");
  mesh.material.map.dispose();
  mesh.material.dispose();
  mesh.geometry.dispose();
});
it("rejects malformed tables, unsupported scene state and invalid resource settings", () => {
  const loader = new ObjectLoader();
  for (const object of [
    { type: "Object3D", visible: 1 },
    { type: "Group", shadow: { bias: 1 } },
    { type: "Scene", environment: "env" },
    { type: "Scene", fog: { type: "Volume" } },
    { type: "SpotLight", shadow: { camera: { type: "OrthographicCamera" } } },
  ])
    expect(() => loader.parse({ object })).toThrow();
  for (const change of [
    (d) => (d.shapes = [{}]),
    (d) => (d.geometries[0].type = "UnknownGeometry"),
    (d) => (d.materials[0].blending = T.AdditiveBlending),
    (d) => (d.materials[0].side = 3),
    (d) => (d.textures[0].colorSpace = 0),
    (d) => (d.textures[0].unpackAlignment = 3),
    (d) => (d.images[0].url.width = -1),
  ]) {
    const mesh = minimalMesh();
    change(mesh);
    expect(() => loader.parse(mesh)).toThrow();
  }
  expect(() => new AnimationLoader().parse({ tracks: [] })).toThrow(/array/);
});
it("reads a minimal position buffer and rejects morph and instance semantics", () => {
  const loader = new BufferGeometryLoader();
  const position = {
    itemSize: 3,
    type: "Float32Array",
    array: [0, 0, 0, 1, 0, 0, 0, 1, 0],
  };
  const attributes = { position };
  const result = loader.parse({ data: { attributes, morphAttributes: {} } });
  expect(result.boundingSphere).toBeNull();
  expect(result.native.vertexCount).toBe(3);
  result.dispose();
  for (const data of [
    { attributes, morphAttributes: { position: [position] } },
    {
      attributes: {
        ...attributes,
        foo: { ...position, isInstancedBufferAttribute: true },
      },
    },
    { attributes: { ...attributes, tangent: position } },
  ])
    expect(() => loader.parse({ data })).toThrow(/Unsupported/);
});
