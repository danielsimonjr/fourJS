import { it, expect, vi } from "vitest";
import { liveMaterialCount } from "@fourjs/materials";
import { liveTextureCount } from "@fourjs/render";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import { MeshBasicNodeMaterial } from "../src/compat/webgpu.js";
import { vec3 } from "../src/compat/tsl.js";

const reference = recorded(
  new URL("./three-loader-methods.test.mjs", import.meta.url),
);
const counts = () => [liveMaterialCount(), liveTextureCount()];
const surfaces = [
  [F.Material, { wireframe: true }],
  [F.MeshBasicMaterial, { color: 0x482e16, wireframe: true }],
  [
    F.MeshStandardMaterial,
    { roughness: 0.4, emissive: 0x606080, metalness: 0.5, alphaTest: 0.25 },
  ],
  [
    F.MeshPhysicalMaterial,
    {
      clearcoat: 0.8,
      thickness: 0.25,
      sheen: 0.2,
      sheenColor: 0x484040,
      ior: 1.4,
    },
  ],
  [F.PointsMaterial, { size: 3, sizeAttenuation: false }],
  [F.LineBasicMaterial, { linewidth: 2, linejoin: "bevel" }],
  [F.LineDashedMaterial, { dashSize: 0.4, gapSize: 0.2, scale: 3 }],
  [
    F.SpriteMaterial,
    { rotation: 0.5, sizeAttenuation: false, alphaHash: true, alphaTest: 0.3 },
  ],
];

it.each(surfaces)(
  "keeps %s identity and render state through construction, edits and JSON",
  (Type, appearance) => {
    const type = Type.name;
    const before = counts();
    const loader = new F.MaterialLoader();
    const surface = loader.createMaterialFromType(type);
    const other = F.MaterialLoader.createMaterialFromType(type);
    expect(surface).toBeInstanceOf(F.Material);
    expect(surface).toBeInstanceOf(F.EventDispatcher);
    expect(surface).toBeInstanceOf(Type);
    expect(other).toBeInstanceOf(Type);
    expect(other.id).not.toBe(surface.id);
    expect(other.uuid).not.toBe(surface.uuid);
    const native = surface.native;
    const settings = {
      name: "Cloud",
      userData: { animation: { phase: 2 } },
      side: F.DoubleSide,
      shadowSide: F.BackSide,
      depthFunc: F.GreaterEqualDepth,
      transparent: true,
      opacity: 0.75,
      visible: false,
      depthTest: false,
      depthWrite: false,
      colorWrite: false,
      alphaToCoverage: true,
      allowOverride: false,
      forceSinglePass: true,
      polygonOffset: true,
      polygonOffsetFactor: -1.25,
      polygonOffsetUnits: 2,
    };
    surface.setValues(settings);
    surface.setValues(appearance);
    expect(surface.native).toBe(native);
    expect(native).toMatchObject({
      side: "double",
      shadowSide: "back",
      depthFunc: "gequal",
      visible: false,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      depthTest: false,
      colorWrite: false,
      allowOverride: false,
      forceSinglePass: true,
      alphaToCoverage: true,
      polygonOffset: { factor: -1.25, units: 2 },
    });
    const json = JSON.parse(JSON.stringify(surface));
    const parsed = loader.parse(json);
    const clone = surface.clone();
    other.copy(surface);
    expect(parsed).toBeInstanceOf(Type);
    expect(parsed.uuid).toBe(surface.uuid);
    expect(clone.uuid).not.toBe(surface.uuid);
    for (const copy of [parsed, clone, other]) {
      expect(copy).toMatchObject(settings);
      expect(copy.native).not.toBe(native);
      expect(copy.userData.animation).not.toBe(surface.userData.animation);
      expect(JSON.parse(JSON.stringify(copy))).toEqual({
        ...json,
        // Physical JSON stores a derived reflectivity. Reconstruction
        // inverts that formula and can differ by one rounding step.
        ...(copy.isMeshPhysicalMaterial && {
          reflectivity: expect.closeTo(json.reflectivity, 14),
        }),
        uuid: copy.uuid,
      });
      copy.dispose();
    }
    expect(surface.version).toBe(0);
    const revision = native.version;
    surface.needsUpdate = false;
    expect(native.version).toBe(revision);
    surface.needsUpdate = true;
    expect(surface.version).toBe(1);
    expect(native.version).toBe(revision + 1);
    const targets = [];
    surface.addEventListener("dispose", (event) => targets.push(event.target));
    surface.dispose();
    expect(targets).toEqual([surface]);
    expect(native.disposed).toBe(true);
    expect(counts()).toEqual(before);
  },
);

it("updates a retained mesh's offset and shadow controls without changing material identity", () => {
  const material = new F.Material({ shadowSide: F.FrontSide });
  const mesh = new F.Mesh(new F.BoxGeometry(), material);
  const native = mesh.native.material;
  material.polygonOffsetFactor = 2;
  material.polygonOffsetUnits = -1;
  expect(native.polygonOffset).toBeUndefined();
  material.polygonOffset = true;
  expect(native.polygonOffset).toEqual({ factor: 2, units: -1 });
  material.setValues({
    polygonOffsetUnits: 3,
    polygonOffsetFactor: 0.1,
    shadowSide: null,
  });
  expect(native.polygonOffset).toEqual({ factor: 0.1, units: 3 });
  expect(native.shadowSide).toBeNull();
  material.polygonOffset = false;
  expect(native.polygonOffset).toBeUndefined();
  const loaded = new F.ObjectLoader().parse(mesh.toJSON());
  expect(loaded.material).toBeInstanceOf(F.Material);
  expect(loaded.material.polygonOffsetFactor).toBe(0.1);
  expect(loaded.material.polygonOffsetUnits).toBe(3);
  for (const object of [loaded, mesh]) {
    object.material.dispose();
    object.geometry.dispose();
    object.native.dispose();
  }
});

it("matches the recorded r187 default constructor and parsed color over a managed transport", async () => {
  const { document, opacity, color } = reference("material");
  const loader = new F.MaterialLoader();
  expect(loader).toBeInstanceOf(F.Loader);
  const defaults = loader.createMaterialFromType(document.type);
  expect(defaults.toJSON()).toEqual({
    ...reference("default material"),
    uuid: defaults.uuid,
  });
  const progress = vi.fn();
  const surface = await loader.loadAsync(
    "data:application/json," + encodeURIComponent(JSON.stringify(document)),
    progress,
  );
  expect(progress).toHaveBeenCalled();
  expect(surface.opacity).toBe(opacity);
  expect(surface.native.opacity).toBe(opacity);
  color.forEach((channel, index) => {
    expect(surface.native.color[index]).toBeCloseTo(channel, 8);
  });
  expect(surface.toJSON()).toEqual(document);
  surface.dispose();
  defaults.dispose();
});

it.each([F.MeshPhysicalMaterial, F.SpriteMaterial])(
  "loads embedded %s maps and gives explicit texture bindings precedence",
  (Type) => {
    const before = counts();
    const source = new F.DataTexture(new Uint8Array([10, 21, 32, 43]), 1, 1);
    const material = new Type({ map: source, opacity: 0.4 });
    const data = JSON.parse(JSON.stringify(material));
    const loader = new F.MaterialLoader();
    const restored = loader.parse(data);
    expect(restored.map).not.toBe(source);
    expect(restored.map.uuid).toBe(source.uuid);
    expect(restored.map.image.data).toEqual(source.image.data);
    expect(restored.native.opacity).toBe(0.4);
    expect(restored.native.map ?? restored.native.texture).toBe(
      restored.map.native,
    );
    const bindings = { [source.uuid]: source };
    expect(loader.setTextures(bindings)).toBe(loader);
    expect(loader.textures).toBe(bindings);
    const resolved = loader.parse(data);
    expect(resolved.map).toBe(source);
    const table = new F.ObjectLoader().parseMaterials(
      [data, { ...data, uuid: "other" }],
      bindings,
    );
    expect(table[data.uuid].map).toBe(source);
    expect(table.other.map).toBe(source);
    for (const surface of [
      material,
      restored,
      resolved,
      ...Object.values(table),
    ])
      surface.dispose();
    expect(source.disposed).toBe(false);
    expect(restored.map.disposed).toBe(false);
    source.dispose();
    restored.map.dispose();
    expect(counts()).toEqual(before);
  },
);

it("rejects unknown surface types, malformed fields and unresolved map references", () => {
  const before = counts();
  const loader = new F.MaterialLoader();
  for (const type of [
    "NotAMaterial",
    "ShaderMaterial",
    "constructor",
    "__proto__",
  ])
    expect(() => loader.createMaterialFromType(type)).toThrow(/Unsupported/);
  const d = { type: "MeshBasicMaterial", uuid: "m" };
  for (const invalid of [
    { name: 2 },
    { uuid: "" },
    { userData: [] },
    { transparent: 1 },
    { map: "missing" },
    { normalMap: "bad" },
    { map: "toString" },
    { vertexShader: "unsupported" },
    { fragmentShader: "unsupported" },
    { depthFunc: 8 },
    { shadowSide: 4 },
    { side: -1 },
    { opacity: NaN },
    { polygonOffsetFactor: 1e300 },
    { polygonOffsetUnits: 0.5 },
    { type: "Material", color: 2 },
    { type: "Material", depthFunc: -1 },
  ])
    expect(() => loader.parse({ ...d, ...invalid })).toThrow();
  expect(() => new F.Material({ depthWrite: 1 })).toThrow(/boolean/);
  expect(() => new F.Material({ name: 3 })).toThrow(/name/);
  expect(() => new F.Material({ userData: [] })).toThrow(/user data/);
  expect(() => new F.Material({ opacity: Infinity })).toThrow(/opacity/);
  expect(() => new F.Material({ shadowSide: 6 })).toThrow(/side/);
  const invalid = new F.Material();
  invalid.userData = { callback() {} };
  expect(() => invalid.clone()).toThrow();
  invalid.dispose();
  expect(() => new F.ObjectLoader().parseMaterials([d, d])).toThrow(
    /Duplicate/,
  );
  expect(() => loader.setTextures({ m: {} }).parse(d)).toThrow(/texture/);
  expect(counts()).toEqual(before);
});

it("releases failed embedded texture imports without disposing external bindings", () => {
  const source = new F.DataTexture(new Uint8Array(4), 1, 1);
  const material = new F.MeshBasicMaterial({ map: source });
  const data = material.toJSON();
  const before = counts();
  const loader = new F.MaterialLoader();
  expect(() => loader.parse({ ...data, depthFunc: -1 })).toThrow(/depth/);
  expect(() =>
    loader.parse({ ...data, textures: [...data.textures, ...data.textures] }),
  ).toThrow(/Duplicate/);
  expect(() =>
    loader.parse({
      ...data,
      images: [{ uuid: data.images[0].uuid, url: "remote.png" }],
    }),
  ).toThrow(/external/);
  loader.setTextures({ [source.uuid]: source });
  expect(() => loader.parse({ ...data, depthFunc: -1 })).toThrow(/depth/);
  expect(source.disposed).toBe(false);
  expect(counts()).toEqual(before);
  source.dispose();
  material.dispose();
});

it("uses Material events, edits and copies with typed graph rebuilds", () => {
  const before = counts();
  const node = new MeshBasicNodeMaterial({
    colorNode: vec3(1, 0, 0),
    color: 0x998800,
  });
  expect(node).toBeInstanceOf(F.Material);
  const original = node.native;
  node.setValues({
    side: F.DoubleSide,
    depthFunc: F.LessDepth,
    polygonOffset: true,
    polygonOffsetUnits: -1,
    wireframe: true,
  });
  expect(node.native).toBe(original);
  expect(node.native.side).toBe("double");
  expect(node.native.depthFunc).toBe("less");
  expect(node.native.polygonOffset.units).toBe(-1);
  node.polygonOffsetUnits = 2;
  expect(node.native.polygonOffset.units).toBe(2);
  const clone = node.clone();
  expect(clone.native).not.toBe(original);
  expect(clone.colorNode).toBe(node.colorNode);
  expect(clone.wireframe).toBe(true);
  expect(() => clone.toJSON()).toThrow(/TSL/);
  const disposed = vi.fn();
  node.addEventListener("dispose", disposed);
  node.colorNode = { build: vi.fn() };
  expect(() => node.native).toThrow(/TSL/);
  expect(node.colorNode.build).not.toHaveBeenCalled();
  expect(original.disposed).toBe(false);
  node.setValues({ colorNode: null, transparent: true });
  expect(node.native.transparent).toBe(true);
  expect(original.disposed).toBe(true);
  expect(disposed).not.toHaveBeenCalled();
  node.dispose();
  expect(disposed).toHaveBeenCalledOnce();
  clone.dispose();
  expect(counts()).toEqual(before);
});

it.each([0, 2.5])(
  "preserves physical IOR %s when the derived reflectivity would clamp",
  (ior) => {
    const material = new F.MeshPhysicalMaterial({ ior });
    const result = new F.MaterialLoader().parse(material.toJSON());
    expect(result.native.ior).toBe(ior);
    result.dispose();
    material.dispose();
  },
);

it("cleans up a decoded material when cancellation wins before delivery", async () => {
  const source = new F.DataTexture(new Uint8Array(4), 1, 1);
  const material = new F.MeshBasicMaterial({ map: source });
  const url =
    "data:application/json," + encodeURIComponent(JSON.stringify(material));
  const before = counts();
  const loader = new F.MaterialLoader();
  const original = F.Material.prototype.setValues;
  const spy = vi
    .spyOn(F.Material.prototype, "setValues")
    .mockImplementationOnce(function (...args) {
      loader.abort();
      return original.apply(this, args);
    });
  try {
    await expect(loader.loadAsync(url)).rejects.toThrow(/abort/i);
    expect(counts()).toEqual(before);
  } finally {
    spy.mockRestore();
    source.dispose();
    material.dispose();
  }
});

it("gives an authored material subclass a live native fallback without accepting it as a JSON constructor", () => {
  class PreviewSurface extends F.Material {
    type = "PreviewSurface";
  }
  const view = new PreviewSurface();
  view.setValues({ opacity: 0.5, side: F.BackSide, uuid: "ignored" });
  expect(view.native.opacity).toBe(0.5);
  expect(view.uuid).not.toBe("ignored");
  expect(() => new F.MaterialLoader().parse(view.toJSON())).toThrow(
    /Unsupported/,
  );
  view.dispose();
});

it("requires complete triangles for a mesh with a bare material", () => {
  const geometry = new F.BufferGeometry().setFromPoints([new F.Vector3()]);
  const material = new F.Material();
  const before = counts();
  expect(() =>
    new F.ObjectLoader().parse({
      object: {
        type: "Mesh",
        material: material.uuid,
        geometry: geometry.uuid,
      },
      materials: [material.toJSON()],
      geometries: [geometry.toJSON()],
    }),
  ).toThrow(/complete triangles/);
  expect(counts()).toEqual(before);
  geometry.dispose();
  material.dispose();
});
