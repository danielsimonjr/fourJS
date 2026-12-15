import * as THREE from "three";
import * as F from "../src/compat/three.js";
import { expect, it } from "vitest";

// Pin resource identities so equality includes UUID references and library order.
function fixture(m) {
  const geometry = new m.BufferGeometry();
  geometry.uuid = "triangles";
  geometry.name = "triangle";
  geometry.userData = { part: "base" };
  const positions = new m.Float32BufferAttribute(
    [0, 0, 0, 1, 0, 0, 0, 1, 0],
    3,
  );
  positions.name = "corners";
  geometry.setAttribute("position", positions).setIndex([0, 1, 2]);
  geometry.setAttribute(
    "uv",
    new m.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2),
  );
  geometry.addGroup(0, 3);
  geometry.boundingSphere = new m.Sphere(new m.Vector3(0.5, 0.5, 0), 1);
  const map = new m.DataTexture(
    new Uint8Array([85, 100, 115, 255, 20, 30, 40, 255]),
    2,
    1,
  );
  map.uuid = "primary";
  map.name = "paint";
  map.source.uuid = "palette";
  map.repeat.set(2, 3);
  map.userData = { sample: "swatch" };
  const alternate = map.clone();
  alternate.uuid = "offset";
  alternate.offset.x = 0.25;
  const paint = new m.MeshBasicMaterial({
    map,
    color: 0xabc123,
    opacity: 0.7,
    transparent: true,
    side: m.DoubleSide,
  });
  paint.uuid = "paint";
  paint.userData = { label: "base" };
  const metal = new m.MeshStandardMaterial({
    map,
    metalness: 0.6,
    roughness: 0.3,
    emissive: 0x112233,
  });
  metal.uuid = "metal";
  const film = new m.MeshPhysicalMaterial({
    map: alternate,
    clearcoat: 0.4,
    transmission: 0.25,
    attenuationDistance: 4,
  });
  film.uuid = "film";
  const scene = new m.Scene(),
    group = new m.Group();
  scene.uuid = "root";
  group.uuid = "pair";
  const surface = new m.Mesh(geometry, paint);
  surface.uuid = "a";
  const copy = surface.clone();
  copy.uuid = "b";
  copy.position.x = 2;
  group.add(surface, copy);
  const sphere = new m.SphereGeometry(2, 8, 6);
  sphere.uuid = "sphere";
  const orb = new m.Mesh(sphere, metal),
    outer = new m.Mesh(sphere, film);
  orb.uuid = "c";
  outer.uuid = "d";
  scene.add(group, orb, outer);
  scene.updateMatrixWorld();
  return { scene, group, surface, geometry, map, paint, metal, film };
}

it("matches complete r187 resource tables for nested meshes with shared texture sources", () => {
  const actual = fixture(F),
    ref = fixture(THREE);
  const expected = ref.scene.toJSON(),
    doc = actual.scene.toJSON();
  expect(doc).toEqual(expected);
  expect(doc.geometries).toHaveLength(2);
  expect(doc.materials).toHaveLength(3);
  expect(doc.textures).toHaveLength(2);
  expect(doc.images).toHaveLength(1);
  expect(JSON.parse(JSON.stringify(actual.scene))).toEqual(
    JSON.parse(JSON.stringify(ref.scene)),
  );
  const restored = new THREE.ObjectLoader().parse(doc);
  const [group, orb, outer] = restored.children;
  const [first, second] = group.children;
  expect(first.geometry).toBe(second.geometry);
  expect(first.material).toBe(second.material);
  expect(first.material.map).toBe(orb.material.map);
  expect(orb.geometry).toBe(outer.geometry);
  expect(orb.material.map).not.toBe(outer.material.map);
  expect(outer.material.map.offset.x).toBe(0.25);
  expect(outer.material.map.image.data).toEqual(actual.map.image.data);
  expect(first.geometry.boundingSphere.radius).toBe(1);
  expect(first.geometry.getAttribute("position").name).toBe("corners");
  expect(second.position.x).toBe(2);
});

it("exports standalone material and mesh roots without retaining caches across edits", () => {
  const a = fixture(F),
    b = fixture(THREE);
  for (const key of [
    "paint",
    "metal",
    "film",
    "geometry",
    "surface",
    "group",
  ]) {
    expect(a[key].toJSON()).toEqual(b[key].toJSON());
  }
  const before = a.surface.toJSON();
  a.map.image.data[2] = b.map.image.data[2] = 42;
  a.paint.color.setHex(0x334477);
  b.paint.color.setHex(0x334477);
  expect(a.surface.toJSON()).toEqual(b.surface.toJSON());
  expect(before.images[0].url.data[2]).toBe(115);
  expect(a.geometry.clone().toJSON().data).toEqual(
    b.geometry.clone().toJSON().data,
  );
  const g = new F.BufferGeometry(),
    ref = new THREE.BufferGeometry();
  g.uuid = ref.uuid;
  expect(g.toJSON()).toEqual(ref.toJSON());
});

it("deduplicates shape records across shape and extrusion meshes", () => {
  function scene(m) {
    const shape = new m.Shape();
    shape
      .moveTo(0, 0)
      .lineTo(1, 0)
      .lineTo(1, 1)
      .lineTo(0, 1)
      .closePath()
      .closePath();
    shape.uuid = "contour";
    const planar = new m.ShapeGeometry(shape),
      solid = new m.ExtrudeGeometry(shape, { depth: 2, bevelEnabled: false });
    planar.uuid = "flat";
    solid.uuid = "solid";
    const root = new m.Group(),
      material = new m.MeshBasicMaterial();
    root.uuid = "pieces";
    material.uuid = "material";
    const a = new m.Mesh(planar, material),
      b = new m.Mesh(solid, material);
    a.uuid = "plane";
    b.uuid = "extrusion";
    root.add(a, b);
    return root;
  }
  const actual = scene(F),
    ref = scene(THREE);
  const doc = actual.toJSON();
  expect(doc).toEqual(ref.toJSON());
  expect(doc.shapes).toHaveLength(1);
  const loaded = new THREE.ObjectLoader().parse(doc);
  expect(loaded.children.map((c) => c.geometry.type)).toEqual([
    "ShapeGeometry",
    "ExtrudeGeometry",
  ]);
  const clone = actual.children[0].geometry.clone();
  expect(new F.Mesh(clone).toJSON().shapes).toEqual(doc.shapes);
});

it("honors explicit resource caches and rejects unresolved animation references", () => {
  const { surface } = fixture(F);
  const tables = {
    geometries: {},
    materials: {},
    images: {},
    textures: {},
    animations: {},
    shapes: {},
  };
  const nested = surface.toJSON(tables);
  expect(nested.metadata).toBeUndefined();
  expect(nested.materials).toBeUndefined();
  expect(tables.materials.paint.map).toBe("primary");
  expect(tables.textures.primary.image).toBe("palette");
  expect(tables.images.palette.url.width).toBe(2);
  surface.animations = [{}];
  expect(() => surface.toJSON()).toThrow(/animations/);
});
