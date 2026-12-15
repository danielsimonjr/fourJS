import * as THREE from "three";
import { expect, it, vi } from "vitest";
import {
  StandardMaterial,
  UnlitMaterial,
  ShadowMaterial,
  ToonMaterial,
} from "@fourjs/materials";
import { Texture } from "@fourjs/render";
import { parseThreeMaterial, createThreeMaterialLoader } from "../src/index.js";
it("loads real basic JSON with identifiers, linear color, depth, stencil and borrowed UUID storage", async () => {
  const map = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const original = new THREE.MeshBasicMaterial({
    color: 0x804020,
    map,
    side: THREE.DoubleSide,
    opacity: 0.75,
    transparent: true,
    depthFunc: THREE.GreaterDepth,
    stencilWrite: true,
    stencilFunc: THREE.EqualStencilFunc,
    stencilRef: 3,
    stencilZPass: THREE.ReplaceStencilOp,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: -1,
  });
  original.name = "Paint";
  original.userData = { lot: 3 };
  const tex = new Texture({ width: 1, height: 1 }),
    resolveTexture = vi.fn(() => tex);
  const asset = await createThreeMaterialLoader({ resolveTexture }).load(
    new Response(JSON.stringify(original.toJSON())),
    "paint.json",
  );
  expect(asset).toMatchObject({
    uuid: original.uuid,
    name: "Paint",
    userData: { lot: 3 },
  });
  expect(asset.material).toBeInstanceOf(UnlitMaterial);
  expect(asset.material).toMatchObject({
    side: "double",
    opacity: 0.75,
    depthFunc: "greater",
    map: tex,
    stencil: { func: "equal", ref: 3, passOp: "replace" },
    polygonOffset: { factor: 2, units: -1 },
  });
  expect(resolveTexture).toHaveBeenCalledWith(
    map.uuid,
    expect.objectContaining({ uuid: map.uuid }),
  );
  const rgba = (asset.material as UnlitMaterial).color;
  const loaded = new THREE.MaterialLoader()
    .setTextures({ [map.uuid]: map })
    .parse(original.toJSON()) as THREE.MeshBasicMaterial;
  expect(asset.material.opacity).toBe(loaded.opacity);
  expect(loaded.map).toBe(map);
  loaded.color
    .toArray()
    .forEach((value, i) => expect(rgba[i]).toBeCloseTo(value, 9));
  loaded.dispose();
  asset.material.dispose();
  expect(tex.disposed).toBe(false);
  tex.dispose();
});
it("reconstructs r187 physical parameters, packed maps, normal handedness and transformed UVs", () => {
  const map = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  map.repeat.set(-2, 0.5);
  map.center.set(0.25, 0.75);
  map.offset.set(0.1, -0.3);
  map.rotation = 0.31;
  map.channel = 1;
  const original = new THREE.MeshPhysicalMaterial({
    roughness: 0.7,
    metalness: 0.25,
    roughnessMap: map,
    metalnessMap: map,
    clearcoat: 0.8,
    clearcoatRoughness: 0.25,
    transmission: 0.4,
    thickness: 0.9,
    attenuationColor: 0x804020,
    sheen: 0.3,
    sheenColor: 0xff8000,
    sheenRoughness: 0.6,
    ior: 1.7,
    iridescence: 0.4,
    anisotropy: 0.3,
    emissive: 0x008000,
    emissiveIntensity: 2,
    normalMap: map,
    normalScale: new THREE.Vector2(0.4, -0.4),
    alphaTest: 0.2,
  });
  const json = JSON.parse(JSON.stringify(original.toJSON()));
  const nativeTexture = new Texture({ width: 1, height: 1 }),
    resolveTexture = vi.fn(() => nativeTexture);
  const mat = parseThreeMaterial(json, { resolveTexture })
    .material as StandardMaterial;
  expect(mat).toBeInstanceOf(StandardMaterial);
  expect(mat.ior).toBeCloseTo(original.ior, 12);
  expect(mat).toMatchObject({
    roughness: 0.7,
    metalness: 0.25,
    clearcoat: 0.8,
    clearcoatRoughness: 0.25,
    transmission: 0.4,
    thickness: 0.9,
    attenuationDistance: Infinity,
    sheenRoughness: 0.6,
    anisotropy: 0.3,
    iridescence: 0.4,
    alphaCutoff: 0.2,
    metalRoughnessMap: nativeTexture,
    normalMap: nativeTexture,
    normalScale: 0.4,
    normalMapFlipY: true,
  });
  expect(mat.sheenColor[1]).toBeCloseTo(original.sheenColor.g * 0.3, 9);
  expect(mat.emissive[1]).toBeCloseTo(original.emissive.g * 2, 9);
  expect(resolveTexture).toHaveBeenCalledTimes(1);
  const rows = mat.textureTransformRows!.subarray(8, 16);
  map.updateMatrix();
  const expected = new THREE.Vector2(0.2, 0.7).applyMatrix3(map.matrix);
  expect(0.2 * (1 + rows[0]) + 0.7 * rows[1] + rows[2]).toBeCloseTo(
    expected.x,
    6,
  );
  expect(0.2 * rows[4] + 0.7 * (1 + rows[5]) + rows[6]).toBeCloseTo(
    expected.y,
    6,
  );
  expect(rows[3]).toBe(1);
  mat.dispose();
  nativeTexture.dispose();
});
it("preserves independent signed normal scales from r187 material JSON and updates them live", () => {
  const map = new THREE.Texture(),
    texture = new Texture({ width: 1, height: 1 });
  const source = new THREE.MeshPhysicalMaterial({
    normalMap: map,
    clearcoatNormalMap: map,
    normalScale: new THREE.Vector2(0, -0.75),
    clearcoatNormalScale: new THREE.Vector2(-1.5, 0),
  });
  const material = parseThreeMaterial(source.toJSON(), {
    resolveTexture: () => texture,
  }).material as StandardMaterial;
  expect(material).toMatchObject({
    normalScale: 0,
    normalScaleY: -0.75,
    clearcoatNormalScale: -1.5,
    clearcoatNormalScaleY: 0,
  });
  material.normalScale = 0.8;
  material.clearcoatNormalScale = -0.6;
  expect(material.normalScaleY).toBe(0.8);
  expect(material.clearcoatNormalScaleY).toBe(-0.6);
  expect(() => {
    material.normalScaleY = NaN;
  }).toThrow(/normalScaleY/);
  expect(() => {
    material.clearcoatNormalScaleY = Infinity;
  }).toThrow(/clearcoatNormalScaleY/);
  material.dispose();
  map.dispose();
  source.dispose();
  texture.dispose();
});
it("keeps masked basic surfaces unlit and rejects unsupported authored behavior", () => {
  const m = parseThreeMaterial(
    new THREE.MeshBasicMaterial({ alphaTest: 0.4 }).toJSON(),
  ).material;
  expect(m).toBeInstanceOf(StandardMaterial);
  expect(m).toMatchObject({ unlit: true, alphaCutoff: 0.4 });
  m.dispose();
  const t = new THREE.Texture();
  for (const material of [
    new THREE.ShaderMaterial(),
    new THREE.MeshBasicMaterial({ wireframe: true }),
    new THREE.MeshBasicMaterial({ alphaMap: t }),
  ]) {
    const texture = new Texture({ width: 1, height: 1 });
    expect(() =>
      parseThreeMaterial(material.toJSON(), { resolveTexture: () => texture }),
    ).toThrow(RangeError);
    texture.dispose();
  }
  expect(() =>
    parseThreeMaterial(new THREE.MeshBasicMaterial({ map: t }).toJSON()),
  ).toThrow(/Unresolved/);
});

it("checks externally supplied material JSON and reports the offending field", () => {
  const basic = { type: "MeshBasicMaterial" };
  for (const [field, value] of Object.entries({
    color: -1,
    depthFunc: 9,
    side: 8,
    shadowSide: 8,
    uuid: 3,
    name: false,
    userData: [],
    opacity: "1",
    depthTest: 1,
    textures: {},
    stencilFunc: 600,
    stencilFail: 2,
    stencilZFail: -1,
    stencilZPass: 17,
    envMapRotation: [0.3, 0, 0, "XYZ"],
    reflectivity: 0.7,
    map: 5,
  })) {
    expect(() => parseThreeMaterial({ ...basic, [field]: value })).toThrow(
      RangeError,
    );
  }
  for (const input of [
    null,
    [],
    7,
    { ...basic, textures: [{}] },
    { ...basic, envMapRotation: {} },
    { ...basic, envMapRotation: [1] },
    { ...basic, blending: 99, transparent: true },
    { ...basic, blending: 5, blendSrc: 999 },
    { ...basic, color: 0.25 },
    { ...basic, color: 0x1000000 },
  ]) {
    expect(() => parseThreeMaterial(input)).toThrow(RangeError);
  }
  const standard = { type: "MeshStandardMaterial" };
  for (const extra of [
    { normalScale: [1] },
    { normalScale: 3 },
    { normalScale: [0, Infinity] },
    { normalMapType: 1 },
    { metalnessMap: "m", roughness: 1, metalness: 0.5 },
  ])
    expect(() => parseThreeMaterial({ ...standard, ...extra })).toThrow(
      RangeError,
    );
  expect(() =>
    parseThreeMaterial({
      type: "MeshPhysicalMaterial",
      clearcoatNormalScale: [1, NaN],
    }),
  ).toThrow(/clearcoatNormalScale/);
  const add = parseThreeMaterial({
    ...basic,
    blending: 2,
    shadowSide: 1,
  }).material;
  expect(add.shadowSide).toBe("back");
  expect(add.blendMode).toMatchObject({
    alpha: { source: "one", dest: "one" },
  });
  add.dispose();
  const opaque = parseThreeMaterial({ ...basic, blending: 0 }).material;
  expect(opaque.transparent).toBe(false);
  opaque.dispose();
});
it("resolves external Object JSON textures with channel selection and valid single active packed maps", () => {
  const base = {
    type: "MeshStandardMaterial",
    lightMap: "light",
    roughnessMap: "packed",
    lightMapIntensity: 2,
  };
  const storage = new Texture({ width: 1, height: 1 });
  const resolveTexture = () => storage;
  const parse = (textureDefinitions: unknown[]) =>
    parseThreeMaterial(base, { resolveTexture, textureDefinitions })
      .material as StandardMaterial;
  const m = parse([{ uuid: "light", channel: 1 }]);
  expect(m.lightMapChannel).toBe(1);
  expect(m.lightMapIntensity).toBe(2);
  expect(m.metalRoughnessMap).toBe(storage);
  m.dispose();
  const def = parse([]);
  expect(def.lightMapChannel).toBe(0);
  def.dispose();
  for (const extra of [
    { offset: [0.1, 0] },
    { repeat: [2, 1] },
    { rotation: 1 },
    { channel: 2 },
    { mapping: 301 },
    { repeat: [2, 0.5], rotation: 0.3 },
  ]) {
    expect(() => parse([{ uuid: "light", ...extra }])).toThrow(RangeError);
  }
  const phys = parseThreeMaterial(
    {
      type: "MeshPhysicalMaterial",
      attenuationDistance: 4,
      metalnessMap: "packed",
      roughness: 0,
    },
    { resolveTexture },
  ).material as StandardMaterial;
  expect(phys.attenuationDistance).toBe(4);
  expect(phys.metalRoughnessMap).toBe(storage);
  phys.dispose();
  const cube = new Texture({ width: 1, height: 1, dimension: "cube" });
  expect(() =>
    parseThreeMaterial({ ...base }, { resolveTexture: () => cube }),
  ).toThrow(/texture/);
  cube.dispose();
  storage.dispose();
  expect(() => parse([])).toThrow(/texture/);
});

it("imports r187 Phong colors, shininess and borrowed diffuse, emission and specular maps", () => {
  const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const source = new THREE.MeshPhongMaterial({
    color: 0x2685ad,
    emissive: 0x381832,
    emissiveIntensity: 2,
    specular: 0xa91a33,
    shininess: 64,
    map: texture,
    emissiveMap: texture,
    specularMap: texture,
    lightMap: texture,
    aoMap: texture,
    lightMapIntensity: 1.75,
    aoMapIntensity: 0.25,
    vertexColors: true,
  });
  const native = new Texture({ width: 1, height: 1 }),
    resolveTexture = vi.fn(() => native);
  const { material } = parseThreeMaterial(source.toJSON(), { resolveTexture });
  if (material.kind !== "node") throw new Error("Expected a shader graph");
  for (const [key, value] of [
    ["color", source.color],
    ["emissive", source.emissive.clone().multiplyScalar(2)],
    ["specular", source.specular],
  ] as const) {
    value
      .toArray()
      .forEach((v, i) => expect(material.getUniform(key)[i]).toBeCloseTo(v, 6));
  }
  expect(material.getUniform("shininess")[0]).toBe(64);
  expect(material.getUniform("aoMapIntensity")[0]).toBe(0.25);
  expect(material.getUniform("lightMapIntensity")[0]).toBe(1.75);
  expect(resolveTexture).toHaveBeenCalledTimes(1);
  for (const name of ["map", "emissiveMap", "specularMap"])
    expect(material.getTexture(name)).toBe(native);
  material.dispose();
  expect(native.disposed).toBe(false);
});
it("imports diffuse-only Lambert and rejects unsupported authored shading fields", () => {
  const source = new THREE.MeshLambertMaterial().toJSON();
  const m = parseThreeMaterial(source).material;
  if (m.kind !== "node") throw new Error("Expected a shader graph");
  expect(m.reflection.uniforms.map((u) => u.name).sort()).toEqual([
    "color",
    "emissive",
  ]);
  for (const edit of [
    { alphaTest: -0.2 },
    { combine: 3 },
    { normalMapType: 2 },
  ])
    expect(() => parseThreeMaterial({ ...source, ...edit })).toThrow();
  expect(() =>
    parseThreeMaterial(
      { ...source, map: "m", textures: [{ uuid: "m", channel: 2 }] },
      { resolveTexture: () => new Texture({ width: 1, height: 1 }) },
    ),
  ).toThrow(/channel/);
});

it("restores cube and panoramic environment modes, masks, combine and material rotation", () => {
  const cube = new Texture({
      dimension: "cube",
      width: 1,
      height: 1,
      data: new Uint8Array(24),
    }),
    pano = new Texture({ width: 2, height: 1, data: new Uint8Array(8) }),
    mask = new Texture({ width: 1, height: 1 });
  const doc = {
    type: "MeshLambertMaterial",
    envMap: "env",
    specularMap: "mask",
    combine: 2,
    envMapRotation: [0.1, -0.2, 0.6, "YZX"],
    reflectivity: 0.7,
    refractionRatio: 0.82,
    envMapIntensity: 0.4,
  };
  for (const [mapping, source] of [
    [301, cube],
    [302, cube],
    [303, pano],
    [304, pano],
  ] as const) {
    const { material } = parseThreeMaterial(
      { ...doc, textures: [{ uuid: "env", mapping }] },
      { resolveTexture: (id) => (id === "env" ? source : mask) },
    );
    if (material.kind !== "node") throw new Error("Expected classic graph");
    expect(material.getTexture("environmentMap")).toBe(source);
    expect(material.getTexture("specularMap")).toBe(mask);
    expect(material.getUniform("reflectivity")[0]).toBeCloseTo(0.7);
    if (mapping === 302 || mapping === 304)
      expect(material.getUniform("refractionRatio")[0]).toBeCloseTo(0.82);
    material.dispose();
    expect(source.disposed).toBe(false);
  }
  for (const value of [
    { envMap: 12 },
    { combine: 5 },
    { envMapRotation: [0] },
    { textures: [{ uuid: "env", mapping: 300 }] },
  ])
    expect(() =>
      parseThreeMaterial({ ...doc, ...value }, { resolveTexture: () => cube }),
    ).toThrow();
  expect(() => parseThreeMaterial(doc)).toThrow(/envMap/);
  for (const texture of [cube, pano, mask]) texture.dispose();
});

it("preserves r187 Standard and Physical material flat shading from producer JSON", () => {
  for (const Type of [THREE.MeshStandardMaterial, THREE.MeshPhysicalMaterial]) {
    const source = new Type({ flatShading: true });
    expect(parseThreeMaterial(source.toJSON()).material).toMatchObject({
      flatShading: true,
    });
    source.dispose();
  }
  expect(() =>
    parseThreeMaterial({ type: "MeshBasicMaterial", flatShading: true }),
  ).toThrow(/flatShading/);
});

it("reads retroreflectivity from a physical material emitted by r187", () => {
  const source = new THREE.MeshPhysicalMaterial({ retroreflectivity: 0.65 });
  expect(parseThreeMaterial(source.toJSON()).material).toMatchObject({
    retroreflectivity: 0.65,
  });
  expect(() =>
    parseThreeMaterial({
      type: "MeshStandardMaterial",
      retroreflectivity: 0.2,
    }),
  ).toThrow(/retroreflectivity/);
});

it("retains material visibility from r187 physical and basic JSON", () => {
  for (const source of [
    new THREE.MeshPhysicalMaterial(),
    new THREE.MeshBasicMaterial(),
  ]) {
    source.visible = false;
    expect(parseThreeMaterial(source.toJSON()).material.visible).toBe(false);
    source.dispose();
  }
});

it("imports r187 authored matcaps, albedo UV state and default capture without adopting texture ownership", () => {
  const capture = new THREE.DataTexture(new Uint8Array(4), 1, 1),
    albedo = capture.clone();
  albedo.offset.set(0.25, 0.125);
  albedo.channel = 1;
  const source = new THREE.MeshMatcapMaterial({
    matcap: capture,
    displacementMap: albedo,
    displacementScale: 1.5,
    displacementBias: -0.25,
    map: albedo,
    vertexColors: true,
  });
  const tex = new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  const imported = parseThreeMaterial(source.toJSON(), {
    resolveTexture: () => tex,
  }).material;
  expect(imported.kind).toBe("node");
  if (imported.kind !== "node") throw Error("Expected graph material");
  expect(imported.getTexture("displacementMap")).toBe(tex);
  expect([...imported.getUniform("displacement")]).toEqual([1.5, -0.25]);
  expect(imported.reflection.attributes).toContain("uv1");
  imported.dispose();
  expect(tex.disposed).toBe(false);
  expect(
    parseThreeMaterial(new THREE.MeshMatcapMaterial().toJSON()).material.kind,
  ).toBe("node");
  for (const data of [
    { matcap: "missing" },
    { matcap: 3 },
    { normalMap: "unsupported" },
  ])
    expect(() =>
      parseThreeMaterial({ type: "MeshMatcapMaterial", ...data }),
    ).toThrow();
  tex.dispose();
  capture.dispose();
  albedo.dispose();
  source.dispose();
});

it("imports a point-light reference supplied separately from Three distance JSON", () => {
  const source = new THREE.MeshDistanceMaterial();
  const imported = parseThreeMaterial(source.toJSON(), {
    distanceReference: {
      referencePosition: [1, 2, -3],
      nearDistance: 1,
      farDistance: 7,
    },
  }).material;
  if (imported.kind !== "node") throw Error("Expected graph material");
  expect(Array.from(imported.getUniform("referencePosition"))).toEqual([
    1, 2, -3,
  ]);
  expect(Array.from(imported.getUniform("distanceRange"))).toEqual([1, 7]);
  expect(() =>
    parseThreeMaterial({ ...source.toJSON(), displacementMap: "missing" }),
  ).toThrow(/Unresolved/);
});

it("imports smooth and faceted Three normal materials with independent opacity", () => {
  for (const side of [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide]) {
    const source = new THREE.MeshNormalMaterial({ side, opacity: 0.3 });
    const smooth = parseThreeMaterial(source.toJSON()).material;
    if (smooth.kind !== "node") throw Error("Expected normal graph");
    expect(smooth.reflection.attributes).toContain("normal");
    expect(smooth.opacity).toBe(0.3);
    expect(smooth.graph.alphaDiscard?.opaque).toBe(true);
    source.flatShading = true;
    source.transparent = true;
    const flat = parseThreeMaterial(source.toJSON()).material;
    if (flat.kind !== "node") throw Error("Expected normal graph");
    expect(flat.reflection.attributes).not.toContain("normal");
    expect(flat.graph.alphaDiscard).toBeUndefined();
    source.dispose();
    flat.dispose();
    smooth.dispose();
  }
  expect(() =>
    parseThreeMaterial({ type: "MeshNormalMaterial", bumpMap: "unresolved" }),
  ).toThrow(/Unresolved/);
});

it("imports all authored Three depth packing modes and rejects unknown modes or unsupported fields", () => {
  for (const depthPacking of [
    THREE.BasicDepthPacking,
    THREE.RGDepthPacking,
    THREE.RGBDepthPacking,
    THREE.RGBADepthPacking,
  ] as const) {
    const source = new THREE.MeshDepthMaterial({ depthPacking, opacity: 0.75 });
    const material = parseThreeMaterial(source.toJSON()).material;
    expect(material.opacity).toBe(
      depthPacking === THREE.BasicDepthPacking ? 0.75 : 1,
    );
    source.dispose();
    material.dispose();
  }
  expect(() =>
    parseThreeMaterial({ type: "MeshDepthMaterial", depthPacking: 3999 }),
  ).toThrow(/depthPacking/);
  expect(() =>
    parseThreeMaterial({ type: "MeshDepthMaterial", vertexColors: true }),
  ).toThrow(/depth material/);
});

it("imports the r187 shadow catcher defaults and authored receiver state", () => {
  const minimal = parseThreeMaterial({ type: "ShadowMaterial" }).material;
  if (!(minimal instanceof ShadowMaterial))
    throw Error("Expected shadow receiver");
  expect(minimal.color).toEqual([0, 0, 0, 1]);
  expect(minimal.transparent).toBe(true);
  expect(minimal.depthWrite).toBe(true);
  const source = new THREE.ShadowMaterial({
    color: 0x804020,
    opacity: 0.3,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const result = parseThreeMaterial(source.toJSON()).material;
  if (!(result instanceof ShadowMaterial))
    throw Error("Expected shadow receiver");
  for (const [i, component] of source.color.toArray().entries())
    expect(result.color[i]).toBeCloseTo(component, 6);
  expect(result.opacity).toBe(0.3);
  expect(result.side).toBe("double");
  expect(result.depthWrite).toBe(false);
  expect(() =>
    parseThreeMaterial({ ...source.toJSON(), map: "unsupported" }),
  ).toThrow(/shadow material/);
  minimal.dispose();
  source.dispose();
  result.dispose();
});

it("recovers r187 toon ramp and emissive state and retains the caller's texture", () => {
  const ramp = new THREE.DataTexture(new Uint8Array(8), 2, 1);
  const source = new THREE.MeshToonMaterial({
    gradientMap: ramp,
    emissive: 0x804020,
    emissiveIntensity: 0.5,
  });
  const texture = new Texture({ width: 2, height: 1, data: new Uint8Array(8) });
  const result = parseThreeMaterial(source.toJSON(), {
    resolveTexture: () => texture,
  }).material;
  if (!(result instanceof ToonMaterial)) throw Error("Expected toon material");
  expect(result.gradientMap).toBe(texture);
  expect(result.emissive[0]).toBeCloseTo(source.emissive.r * 0.5);
  result.dispose();
  expect(texture.disposed).toBe(false);
  texture.dispose();
  expect(() =>
    parseThreeMaterial(source.toJSON(), { resolveTexture: () => texture }),
  ).toThrow(/gradientMap texture/);
  expect(() =>
    parseThreeMaterial({ type: "MeshToonMaterial", gradientMap: 1 }),
  ).toThrow(/gradientMap/);
  ramp.dispose();
  source.dispose();
});
