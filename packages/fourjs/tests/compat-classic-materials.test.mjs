import { expect, it, vi } from "vitest";
import { liveMaterialCount, NodeMaterial } from "@fourjs/materials";
import {
  liveTextureCount,
  beginShaderDrawUpdates,
  toonOutlineMeshes,
  NullRenderer,
} from "@fourjs/render";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";

const constructors = {
  MeshLambertMaterial: F.MeshLambertMaterial,
  MeshPhongMaterial: F.MeshPhongMaterial,
};
const operations = {
  AddOperation: F.AddOperation,
  MixOperation: F.MixOperation,
  MultiplyOperation: F.MultiplyOperation,
};
const materials = recorded(
  new URL("./three-material.test.mjs", import.meta.url),
);
const modes = recorded(
  new URL("./three-material-modes.test.mjs", import.meta.url),
);
const controls = recorded(
  new URL("./r187-surface-import.test.mjs", import.meta.url),
);
const counts = () => [liveMaterialCount(), liveTextureCount()];
const pixel = () => ({
  data: Uint8Array.of(64, 128, 192, 255),
  width: 1,
  height: 1,
});
const texture = () => new F.DataTexture(pixel().data, 1, 1);
const cube = () => new F.CubeTexture(Array.from({ length: 6 }, pixel));

it.each(["lambert", "phong"])(
  "restores the recorded %s reflectance, maps and editable settings",
  (name) => {
    const before = counts();
    const reference = materials(name);
    const doc = reference.document ?? reference;
    const surface = new F.MaterialLoader().parse(doc);
    expect(surface).toBeInstanceOf(constructors[doc.type]);
    expect(surface["is" + doc.type]).toBe(true);
    expect(surface).toBeInstanceOf(F.Material);
    expect(surface.toJSON()).toEqual(doc);
    expect(surface.native).toBeInstanceOf(NodeMaterial);
    if (name === "phong") {
      for (const [slot, value] of Object.entries(reference.colors)) {
        expect(surface[slot].native).toEqual(
          value.map(
            (c) => c / (slot === "emissive" ? doc.emissiveIntensity : 1),
          ),
        );
        expect(surface.native.getUniform(slot)).toEqual(
          Float32Array.from(value),
        );
      }
      for (const slot of [
        "map",
        "aoMap",
        "lightMap",
        "specularMap",
        "emissiveMap",
      ]) {
        expect(surface[slot]).toBe(surface.map);
        expect(surface.native.getTexture(slot)).toBe(surface.map.native);
      }
      expect(surface.native.getUniform("shininess")[0]).toBe(64);
    }
    const edited = controls(doc.type + " controls").json;
    surface.dispose();
    surface.map?.dispose();
    const restored = new F.MaterialLoader().parse(edited);
    expect(restored.toJSON()).toEqual(edited);
    restored.dispose();
    expect(counts()).toEqual(before);
  },
);

it.each(["MeshLambertMaterial", "MeshPhongMaterial"])(
  "round trips %s cube and equirectangular environment modes",
  (type) => {
    const before = counts();
    const map = cube(),
      panorama = texture();
    panorama.mapping = F.EquirectangularReflectionMapping;
    for (const mode of ["AddOperation", "MixOperation", "MultiplyOperation"]) {
      const { document: doc } = modes(type + " " + mode);
      // The recorded cube is empty. Supply complete caller-owned pixels for the same slot.
      const m = new F.MaterialLoader()
        .setTextures({ [doc.envMap]: map })
        .parse(doc);
      expect(m.combine).toBe(operations[mode]);
      expect(m.envMap).toBe(map);
      expect(m.native.getTexture("environmentMap")).toBe(map.native);
      const original = m.native;
      m.envMapRotation.x = 0.25;
      expect(m.native).not.toBe(original);
      expect(original.disposed).toBe(true);
      const restored = new F.MaterialLoader().parse(m.toJSON());
      expect(restored.combine).toBe(m.combine);
      expect(restored.envMap).toBeInstanceOf(F.CubeTexture);
      expect(restored.envMapRotation.equals(m.envMapRotation)).toBe(true);
      restored.dispose();
      restored.envMap.dispose();
      m.dispose();
    }
    const m = new constructors[type]({
      envMap: panorama,
      reflectivity: 0.25,
      refractionRatio: 0.875,
      specularMap: texture(),
    });
    expect(m.native.getTexture("specularMap")).toBe(m.specularMap.native);
    expect(m.native.getUniform("reflectivity")[0]).toBe(0.25);
    const original = m.native;
    panorama.mapping = F.EquirectangularRefractionMapping;
    expect(m.native.getUniform("refractionRatio")[0]).toBe(0.875);
    expect(original.disposed).toBe(true);
    map.mapping = F.CubeRefractionMapping;
    m.envMap = map;
    expect(m.native.getUniform("refractionRatio")[0]).toBe(0.875);
    const snapshot = m.native;
    m.refractionRatio = 0.5;
    m.reflectivity = 0.75;
    expect(m.native).toBe(snapshot);
    expect(snapshot.getUniform("refractionRatio")[0]).toBe(0.5);
    expect(snapshot.getUniform("reflectivity")[0]).toBe(0.75);
    m.dispose();
    m.specularMap.dispose();
    map.dispose();
    panorama.dispose();
    expect(counts()).toEqual(before);
  },
);

it.each(["MeshLambertMaterial", "MeshPhongMaterial"])(
  "retains borrowed textures and independent numeric state when cloning %s",
  (type) => {
    const before = counts();
    const m = F.MaterialLoader.createMaterialFromType(type);
    const a = texture();
    const b = texture();
    m.setValues({
      map: a,
      alphaMap: b,
      aoMap: b,
      lightMap: a,
      emissiveMap: a,
      specularMap: b,
      displacementMap: a,
      bumpMap: b,
      flatShading: true,
      vertexColors: true,
      alphaHash: true,
      alphaTest: 0.25,
    });
    const original = m.native;
    const onDispose = vi.fn();
    m.addEventListener("dispose", onDispose);
    m.color = new F.Color(0.5, 0.25, 0.125);
    m.emissive = new F.Color(0.25, 0, 0.125);
    m.emissiveIntensity = 0.5;
    m.lightMapIntensity = 0.125;
    m.aoMapIntensity = 0.25;
    m.bumpScale = 0.75;
    m.displacementScale = 0.25;
    expect(m.native).toBe(original);
    expect([...original.getUniform("color")]).toEqual([0.5, 0.25, 0.125]);
    expect([...original.getUniform("emissive")]).toEqual([0.125, 0, 0.0625]);
    expect(original.getUniform("lightMapIntensity")[0]).toBe(0.125);
    expect(original.getUniform("aoMapIntensity")[0]).toBe(0.25);
    expect(original.getUniform("bumpScale")[0]).toBe(0.75);
    expect(original.getUniform("displacement")[0]).toBe(0.25);
    if (m.isMeshPhongMaterial) {
      m.specular = new F.Color(0, 0.5, 1);
      m.shininess = 5;
      expect(m.native).toBe(original);
      expect([...original.getUniform("specular")]).toEqual([0, 0.5, 1]);
      expect(original.getUniform("shininess")[0]).toBe(5);
    }
    const clone = m.clone();
    expect(clone.toJSON()).toEqual({ ...m.toJSON(), uuid: clone.uuid });
    expect(clone.native).not.toBe(original);
    expect(clone.alphaMap).toBe(b);
    expect(clone.color).not.toBe(m.color);
    expect(clone.emissive).not.toBe(m.emissive);
    expect(clone.envMapRotation).not.toBe(m.envMapRotation);
    const copy = new constructors[type]().copy(m);
    expect(copy.toJSON()).toEqual({ ...m.toJSON(), uuid: copy.uuid });
    const restored = new F.MaterialLoader().parse(m.toJSON());
    expect(restored.map).toBe(restored.emissiveMap);
    expect(restored.alphaMap).toBe(restored.bumpMap);
    expect(restored.alphaMap).not.toBe(restored.map);
    restored.map.dispose();
    restored.alphaMap.dispose();
    restored.dispose();
    copy.dispose();
    clone.dispose();
    a.offset.x = 0.25;
    expect(m.native).not.toBe(original);
    expect(original.disposed).toBe(true);
    m.dispose();
    expect(onDispose).toHaveBeenCalledOnce();
    expect(a.native.disposed).toBe(false);
    expect(b.native.disposed).toBe(false);
    expect(m.native.disposed).toBe(false);
    m.dispose();
    a.dispose();
    b.dispose();
    expect(counts()).toEqual(before);
  },
);

it("recreates shared Phong surfaces through scene JSON and synchronizes edits on every mesh", () => {
  const before = counts();
  const map = texture();
  const surface = new F.MeshPhongMaterial({ map, normalMap: map });
  const mesh = new F.Mesh(new F.PlaneGeometry(), surface);
  const scene = new F.Scene().add(mesh, mesh.clone());
  const [a, b] = new F.ObjectLoader().parse(
    JSON.parse(JSON.stringify(scene)),
  ).children;
  expect(a.material).toBeInstanceOf(F.MeshPhongMaterial);
  expect(a.material).toBe(b.material);
  const original = a.native.material;
  a.material.normalScale.set(0.5, 0.75);
  a.syncResources();
  expect([...original.getUniform("normalScale")]).toEqual([0.5, 0.75]);
  a.material.normalMap = null;
  a.syncResources();
  b.syncResources();
  expect(a.native.material).not.toBe(original);
  expect(original.disposed).toBe(true);
  expect(b.native.material).toBe(a.native.material);
  for (const item of [...scene.children, a, b]) item.native.dispose();
  mesh.geometry.dispose();
  a.geometry.dispose();
  a.material.map.dispose();
  a.material.dispose();
  surface.dispose();
  map.dispose();
  expect(counts()).toEqual(before);
});

it("rejects invalid settings and texture declarations while retaining the last valid graph", () => {
  const before = counts();
  const loader = new F.MaterialLoader();
  for (const fields of [
    { alphaTest: 2 },
    { combine: 3 },
    { alphaHash: 1 },
    { specular: "red" },
    { shininess: Infinity },
    { aoMapIntensity: 1e100 },
    { envMapRotation: [0, 0, 0, "BAD"] },
    { gradientMap: "Missing" },
  ])
    expect(() =>
      loader.parse({ type: "MeshPhongMaterial", ...fields }),
    ).toThrow();
  const map = texture();
  expect(() => new F.MeshLambertMaterial({ envMap: map })).toThrow(
    /environment/,
  );
  const m = new F.MeshPhongMaterial({ map });
  const original = m.native;
  map.matrixAutoUpdate = false;
  map.matrix.elements[2] = 0.5;
  expect(() => m.native).toThrow(/affine/);
  map.matrix.identity();
  expect(m.native).toBe(original);
  m.dispose();
  map.dispose();
  expect(counts()).toEqual(before);
});

it("sums visible hemispheres once per view across materials and resets the coefficients each frame", () => {
  const renderer = new NullRenderer();
  const diffuse = new F.MeshLambertMaterial();
  const glossy = new F.MeshPhongMaterial();
  const scene = new F.Scene();
  const red = new F.HemisphereLight(0xff0000, 0x0000ff, Math.PI);
  const green = new F.HemisphereLight(0x00ff00, 0, Math.PI);
  const hidden = new F.Group().add(
    new F.HemisphereLight(0xffffff, 0xffffff, Math.PI),
  );
  hidden.visible = false;
  green.layers.set(1);
  scene.add(red, green, hidden);
  const spy = vi.spyOn(red.native, "addHemisphereCoefficients");
  const view = { camera: new F.PerspectiveCamera().native };
  const a = { material: diffuse.native },
    b = { material: glossy.native };
  const frame = beginShaderDrawUpdates(renderer, scene.native);
  frame.beforeDraw(a, { ...view, layerMask: 3 }, 0);
  frame.beforeDraw(b, { ...view, layerMask: 3 }, 0);
  expect(spy).toHaveBeenCalledTimes(1);
  for (const { material } of [a, b]) {
    expect([...material.getUniform("hemisphereConstant")]).toEqual([
      0.5, 0.5, 0.5,
    ]);
    expect([...material.getUniform("hemisphereY")]).toEqual([0.5, 0.5, -0.5]);
  }
  frame.beforeDraw(a, view, 1);
  expect([...a.material.getUniform("hemisphereConstant")]).toEqual([
    0.5, 0, 0.5,
  ]);
  red.visible = false;
  beginShaderDrawUpdates(renderer, scene.native).beforeDraw(a, view, 0);
  expect([...a.material.getUniform("hemisphereConstant")]).toEqual([0, 0, 0]);
  spy.mockRestore();
  diffuse.dispose();
  glossy.dispose();
  renderer.dispose();
});

it("restores recorded r187 toon material documents including shared paint and light-response maps", () => {
  const before = counts();
  const copy = recorded(
    new URL("./three-material-copy-methods.test.mjs", import.meta.url),
  );
  const loader = new F.MaterialLoader();
  for (const source of [
    controls("MeshToonMaterial state").json,
    materials("toon").source,
    copy("toon").document,
  ]) {
    const material = loader.parse(source);
    expect(material).toBeInstanceOf(F.MeshToonMaterial);
    expect(material).toBeInstanceOf(F.Material);
    expect(material.isMeshToonMaterial).toBe(true);
    expect(material.toJSON()).toEqual(source);
    expect(material.native).toBeInstanceOf(NodeMaterial);
    expect(material.native.getUniform("emissive")).toEqual(
      Float32Array.from(
        material.emissive.native,
        (c) => c * source.emissiveIntensity,
      ),
    );
    if (source.gradientMap)
      expect(material.native.getTexture("gradientMap")).toBe(
        material.gradientMap.native,
      );
    else expect(material.gradientMap).toBe(null);
    if (source.map) expect(material.map).toBe(material.gradientMap);
    const clone = material.clone();
    expect(clone.toJSON()).toEqual({ ...source, uuid: clone.uuid });
    expect(clone.gradientMap).toBe(material.gradientMap);
    expect(clone.native).not.toBe(material.native);
    clone.dispose();
    material.dispose();
    material.gradientMap?.dispose();
  }
  expect(counts()).toEqual(before);
});

it("retains caller ownership across gradient replacement, hemisphere lighting and object serialization", () => {
  const before = counts();
  const gradient = new F.DataTexture(
    Uint8Array.of(0, 128, 255),
    3,
    1,
    F.RedFormat,
  );
  const material = F.MaterialLoader.createMaterialFromType("MeshToonMaterial");
  const untextured = material.native;
  expect(untextured.reflection.textures).toHaveLength(0);
  material.gradientMap = gradient;
  const ramp = material.native;
  expect(untextured.disposed).toBe(true);
  expect(ramp.getTexture("gradientMap")).toBe(gradient.native);
  expect(ramp.reflection.attributes).not.toContain("uv");
  expect(ramp.getUniform("hemisphereConstant")).toHaveLength(3);
  const mesh = new F.Mesh(new F.PlaneGeometry(), material);
  const scene = new F.Scene().add(mesh, mesh.clone());
  const restored = new F.ObjectLoader().parse(
    JSON.parse(JSON.stringify(scene)),
  );
  const [a, b] = restored.children;
  expect(toonOutlineMeshes(restored.native)).toEqual([a.native, b.native]);
  expect(a.material).toBeInstanceOf(F.MeshToonMaterial);
  expect(a.material).toBe(b.material);
  expect(a.material.gradientMap.format).toBe(F.RedFormat);
  expect([...a.material.gradientMap.image.data]).toEqual([0, 128, 255]);
  const next = texture();
  material.setValues({
    color: 0xff00ff,
    emissive: 0x0000ff,
    emissiveIntensity: 0.25,
  });
  expect(material.native).toBe(ramp);
  expect([...ramp.getUniform("color")]).toEqual([1, 0, 1]);
  expect([...ramp.getUniform("emissive")]).toEqual([0, 0, 0.25]);
  material.setValues({ gradientMap: next, flatShading: true });
  expect(material.native.getTexture("gradientMap")).toBe(next.native);
  expect(material.toJSON().flatShading).toBe(true);
  expect(ramp.disposed).toBe(true);
  material.gradientMap = null;
  expect(material.native.reflection.textures).toHaveLength(0);
  mesh.syncResources();
  expect(toonOutlineMeshes(mesh.native)).toEqual([mesh.native]);
  for (const child of [...scene.children, a, b]) child.native.dispose();
  material.dispose();
  mesh.geometry.dispose();
  a.geometry.dispose();
  a.material.gradientMap.dispose();
  a.material.dispose();
  expect(gradient.native.disposed).toBe(false);
  expect(next.native.disposed).toBe(false);
  gradient.dispose();
  next.dispose();
  expect(counts()).toEqual(before);
});

it("refuses malformed light-response bindings and unsupported toon map types", () => {
  const before = counts();
  const source = materials("toon").source;
  const loader = new F.MaterialLoader();
  for (const fields of [
    { envMap: source.gradientMap },
    { specularMap: source.gradientMap },
    { gradientMap: "missing" },
    { gradientMap: 1 },
  ])
    expect(() => loader.parse({ ...source, ...fields })).toThrow();
  const owned = texture();
  const material = loader
    .setTextures({ [source.gradientMap]: owned })
    .parse(source);
  expect(material.gradientMap).toBe(owned);
  const graph = material.native;
  owned.dispose();
  expect(() => material.native).toThrow(/live/);
  expect(graph.disposed).toBe(false);
  material.gradientMap = null;
  expect(material.native).not.toBe(graph);
  expect(graph.disposed).toBe(true);
  material.dispose();
  expect(counts()).toEqual(before);
});
