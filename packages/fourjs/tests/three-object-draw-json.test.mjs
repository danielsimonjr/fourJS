import { expect, it } from "vitest";
import * as T from "three";
import { BufferGeometry } from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
import { SpriteMaterial, UnlitMaterial } from "@fourjs/materials";
import {
  CameraFacingSprite,
  Mesh,
  PointCloud,
  Texture,
  getSceneFog,
  setSceneBackgroundColor,
  setSceneFog,
} from "@fourjs/render";
import {
  Bone,
  Group,
  MorphWeights,
  Scene,
  Skeleton,
  resolveWorldTransform,
} from "@fourjs/scene";
import { parseThreeObject, writeThreeObject } from "../src/index.ts";

/**
 * Two-way Object JSON comparisons for the draw and container types (#1383d):
 * `Sprite`, `Line`, `LineLoop`, `LineSegments`, `Points`, `PointCloud`,
 * `Group`, `Scene`, `Mesh` and `SkinnedMesh`.
 *
 * Every row builds the object in r187, serialises it with `toJSON()`, loads
 * that record with fourJS *and* with r187's own `ObjectLoader`, and then writes
 * the same object from fourJS and loads that with r187 again. A field that both
 * engines agree to drop would pass a symmetric comparison, so each row pins the
 * authored record first and compares named fields on both sides afterwards. A
 * uuid-only match is not a comparison: the shared-geometry rows require one
 * `BufferGeometry` instance after reload, and the draw rows compare indices.
 */

/** Wraps a bare object record in the document `ObjectLoader` expects. */
const document = (object) => ({
  metadata: { version: 4.7, type: "Object" },
  object,
});

/** Round-trips a record through JSON exactly as a saved scene file would. */
function through(value) {
  return JSON.parse(JSON.stringify(value));
}

/** The four-corner triangle every draw fixture starts from. */
function triangle(offset = 0) {
  const g = new T.BufferGeometry();
  g.setAttribute(
    "position",
    new T.Float32BufferAttribute(
      [0, 0, 0, 1, 0, 0, 0, 1, 0].map(
        (value, i) => value + offset * (i % 3 === 0),
      ),
      3,
    ),
  );
  g.setIndex([0, 1, 2]);
  return g;
}

/** A four-vertex open polyline, so strips and loops differ in index count. */
function polyline() {
  const g = new T.BufferGeometry();
  g.setAttribute(
    "position",
    new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3),
  );
  g.setIndex([0, 1, 2, 3]);
  return g;
}

/** Compares all 16 local matrix elements against the authored local matrix. */
function expectLocalMatrix(actual, authored, digits = 9) {
  expect(actual).toHaveLength(16);
  for (let i = 0; i < 16; i++)
    expect(actual[i]).toBeCloseTo(authored[i], digits);
}

/** r187's linear working-space RGB for a packed sRGB colour, its own conversion. */
function linearRgb(hex) {
  const c = new T.Color(hex);
  return [c.r, c.g, c.b];
}

/**
 * fourJS decodes packed sRGB in `@fourjs/math` and r187 in `Color.setHex`; the
 * two agree to about one double-precision ulp per channel, so a colour is
 * compared channel by channel rather than as an identical array.
 */
function expectLinearRgb(actual, hex) {
  expect(actual).toHaveLength(3);
  linearRgb(hex).forEach((value, i) =>
    expect(actual[i]).toBeCloseTo(value, 10),
  );
}

/** r187's own local matrix, after a pose edit and the update `toJSON` relies on. */
function authoredMatrix(object) {
  object.updateMatrix();
  return object.matrix.elements.slice();
}

it("round-trips a sprite's centre, transform, layers and material in both directions", () => {
  const source = new T.Sprite(
    new T.SpriteMaterial({
      color: 0x336699,
      rotation: 0.4,
      sizeAttenuation: false,
      opacity: 0.7,
      transparent: true,
    }),
  );
  source.name = "hud badge";
  source.center.set(0.25, 0.75);
  source.position.set(3, -4, 5.5);
  source.rotation.z = 0.62;
  source.scale.set(2, 0.5, 1);
  source.layers.set(2);
  source.renderOrder = 4;
  source.castShadow = true;
  const matrix = authoredMatrix(source);

  const json = through(source.toJSON());
  // Pin the authored record: a reader that drops `center` and a writer that
  // drops it too would still agree with each other.
  expect(json.object.type).toBe("Sprite");
  expect(json.object.center).toEqual([0.25, 0.75]);
  expect(json.materials[0].type).toBe("SpriteMaterial");
  expect(json.materials[0].rotation).toBe(0.4);
  expect(json.materials[0].sizeAttenuation).toBe(false);
  expect(json.geometries).toBeUndefined();

  const reference = new T.ObjectLoader().parse(json);
  const asset = parseThreeObject(json);
  try {
    expect(reference.center.toArray()).toEqual([0.25, 0.75]);
    expect(reference.material.rotation).toBe(0.4);
    expect(reference.material.sizeAttenuation).toBe(false);
    expect(reference.material.color.getHex()).toBe(0x336699);
    expectLocalMatrix(reference.matrix.elements, matrix);

    const sprite = asset.root;
    expect(sprite).toBeInstanceOf(CameraFacingSprite);
    expect(sprite.anchor.x).toBe(0.25);
    expect(sprite.anchor.y).toBe(0.75);
    expect(sprite.screenRotation).toBe(0.4);
    expect(sprite.sizeAttenuation).toBe(false);
    expect(sprite.material).toBeInstanceOf(SpriteMaterial);
    expectLinearRgb(sprite.material.tint.slice(0, 3), 0x336699);
    expect(sprite.layers).toBe(4);
    sprite.transform.updateLocalMatrix();
    expectLocalMatrix(sprite.transform.localMatrix.elements, matrix);
    expect(asset.geometries.size).toBe(0);

    const written = writeThreeObject(sprite);
    expect(written.object.type).toBe("Sprite");
    expect(written.object.center).toEqual([0.25, 0.75]);
    expect(written.object.layers).toBe(4);
    expect(written.object.renderOrder).toBe(4);
    expect(written.object.castShadow).toBe(true);
    // fourJS always emits the table; r187 omits it. An empty table reloads the
    // same as an absent one, so the row asserts emptiness rather than absence.
    expect(written.geometries).toEqual([]);
    expect(written.materials[0].type).toBe("SpriteMaterial");
    expect(written.materials[0].rotation).toBe(0.4);
    expect(written.materials[0].sizeAttenuation).toBe(false);
    expect(written.materials[0].color).toBe(0x336699);
    expect(written.materials[0].opacity).toBeCloseTo(0.7, 9);
    expect(written.materials[0].transparent).toBe(true);

    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.type).toBe("Sprite");
    expect(reloaded.center.toArray()).toEqual([0.25, 0.75]);
    expect(reloaded.material.rotation).toBe(0.4);
    expect(reloaded.material.sizeAttenuation).toBe(false);
    expect(reloaded.material.color.getHex()).toBe(0x336699);
    expect(reloaded.layers.mask).toBe(4);
    expect(reloaded.renderOrder).toBe(4);
    expectLocalMatrix(reloaded.matrix.elements, matrix);
  } finally {
    asset.dispose();
  }
});

it("refuses a sprite material with a texture rather than inventing a map record", () => {
  const texture = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(255, 255, 255, 255),
  });
  const sprite = new CameraFacingSprite(
    new SpriteMaterial({ texture, tint: [1, 0.5, 0.5, 1] }),
  );
  try {
    expect(() => writeThreeObject(sprite)).toThrow(/texture definitions/);
  } finally {
    sprite.dispose();
    texture.dispose();
  }
});

it("round-trips connected, closed and independent lines with authored indices and shared geometry", () => {
  const geometry = polyline();
  const material = new T.LineBasicMaterial({ color: 0x112233 });
  const source = new T.Group();
  const line = new T.Line(geometry, material);
  const loop = new T.LineLoop(geometry, material);
  const segments = new T.LineSegments(geometry, material);
  line.position.set(1, 2, 3);
  loop.position.set(-1, 0.5, 2);
  segments.position.set(0, -2, 1);
  source.add(line, loop, segments);
  // r187's `toJSON` writes `object.matrix`, which only `updateMatrix` refreshes.
  source.updateMatrixWorld(true);

  const json = through(source.toJSON());
  expect(json.object.children.map((c) => c.type)).toEqual([
    "Line",
    "LineLoop",
    "LineSegments",
  ]);
  expect(json.geometries).toHaveLength(1);
  expect(json.object.children.map((c) => c.geometry)).toEqual([
    json.geometries[0].uuid,
    json.geometries[0].uuid,
    json.geometries[0].uuid,
  ]);
  expect(json.geometries[0].data.index.array).toEqual([0, 1, 2, 3]);

  const reference = new T.ObjectLoader().parse(json);
  const asset = parseThreeObject(json);
  try {
    expect(reference.children.map((c) => c.type)).toEqual([
      "Line",
      "LineLoop",
      "LineSegments",
    ]);
    expect(reference.children[0].geometry).toBe(reference.children[1].geometry);
    expect(reference.children[0].geometry).toBe(reference.children[2].geometry);
    expect([...reference.children[0].geometry.index.array]).toEqual([
      0, 1, 2, 3,
    ]);

    const written = writeThreeObject(asset.root);
    expect(written.object.children.map((c) => c.type)).toEqual([
      "Line",
      "LineLoop",
      "LineSegments",
    ]);
    // One authored geometry, not one expanded-view geometry per draw.
    expect(written.geometries).toHaveLength(1);
    expect(written.geometries[0].data.index.array).toEqual([0, 1, 2, 3]);
    const sharedId = written.geometries[0].uuid;
    expect(written.object.children.map((child) => child.geometry)).toEqual([
      sharedId,
      sharedId,
      sharedId,
    ]);

    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.children.map((c) => c.type)).toEqual([
      "Line",
      "LineLoop",
      "LineSegments",
    ]);
    expect(reloaded.children[0].geometry).toBe(reloaded.children[1].geometry);
    expect(reloaded.children[1].geometry).toBe(reloaded.children[2].geometry);
    expect([...reloaded.children[0].geometry.index.array]).toEqual([
      0, 1, 2, 3,
    ]);
    expect(
      reloaded.children.map((c) => c.matrix.elements.slice(12, 15)),
    ).toEqual([
      [1, 2, 3],
      [-1, 0.5, 2],
      [0, -2, 1],
    ]);
    expect(reloaded.children[0].material.color.getHex()).toBe(0x112233);
  } finally {
    asset.dispose();
  }
});

it("keeps a partial strip segment from being expanded twice on reload", () => {
  // A multi-group strip arrives as one view per section. Each view holds an
  // expanded segment list, so the reloaded object must stay LineSegments —
  // declaring it Line would make r187 expand the already-expanded pairs again.
  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute([-1, 0, 0, 0, 0, 0, 1, 0, 0, 2, 0, 0], 3),
  );
  geometry.addGroup(0, 3, 0);
  geometry.addGroup(1, 3, 1);
  const source = new T.Line(geometry, [
    new T.LineBasicMaterial(),
    new T.LineBasicMaterial(),
  ]);
  const json = through(source.toJSON());
  expect(json.object.type).toBe("Line");
  expect(json.object.material).toHaveLength(2);

  const asset = parseThreeObject(json);
  try {
    const written = writeThreeObject(asset.root);
    expect(written.object.type).toBe("Object3D");
    expect(written.object.children).toHaveLength(2);
    for (const child of written.object.children) {
      expect(child.type).toBe("LineSegments");
      // Two vertices per section, not four expanded endpoints.
      expect(child.geometry).toBeDefined();
    }
    // Each section is already a segment list: two consecutive pairs per view.
    expect(written.geometries.map((g) => g.data.index.array)).toEqual([
      [0, 1, 1, 2],
      [1, 2, 2, 3],
    ]);
    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.children.map((c) => [...c.geometry.index.array])).toEqual([
      [0, 1, 1, 2],
      [1, 2, 2, 3],
    ]);
  } finally {
    asset.dispose();
  }
});

it("keeps a dashed line's authored dash values and re-expands them in r187", () => {
  // fourJS bakes the dash pattern into the geometry at import, so the record a
  // re-export writes must carry the authored LineDashedMaterial values back, and
  // the object must still say Line — the authored stream, not the baked pairs.
  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute([0, 0, 0, 4, 0, 0], 3),
  );
  geometry.setAttribute(
    "lineDistance",
    new T.Float32BufferAttribute([0, 4], 1),
  );
  const source = new T.Line(
    geometry,
    new T.LineDashedMaterial({ dashSize: 1, gapSize: 1, scale: 2 }),
  );
  const json = through(source.toJSON());
  expect(json.object.type).toBe("Line");
  expect(json.materials[0].type).toBe("LineDashedMaterial");

  const asset = parseThreeObject(json);
  try {
    // The imported view is a baked dash subdivision: it keeps the authored
    // vertex stream, so the record can point back at it.
    const baked = asset.root.bindGeometry;
    expect(baked.mode).toBe("lines");

    const written = writeThreeObject(asset.root);
    expect(written.object.type).toBe("Line");
    expect(written.materials[0].type).toBe("LineDashedMaterial");
    expect(written.materials[0].dashSize).toBe(1);
    expect(written.materials[0].gapSize).toBe(1);
    expect(written.materials[0].scale).toBe(2);
    // The authored two-vertex stream, not the baked pairs.
    expect(written.geometries[0].data.attributes.position.array).toEqual([
      0, 0, 0, 4, 0, 0,
    ]);

    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.type).toBe("Line");
    expect(reloaded.material.type).toBe("LineDashedMaterial");
    expect(reloaded.material.dashSize).toBe(1);
    expect(reloaded.material.gapSize).toBe(1);
    expect(reloaded.material.scale).toBe(2);
    expect([...reloaded.geometry.attributes.position.array]).toEqual([
      0, 0, 0, 4, 0, 0,
    ]);
  } finally {
    asset.dispose();
  }
});

it("round-trips points with the point material's size, attenuation and colour", () => {
  const geometry = triangle();
  const source = new T.Points(
    geometry,
    new T.PointsMaterial({
      color: 0x123456,
      size: 2.5,
      sizeAttenuation: false,
    }),
  );
  source.position.set(0.5, -1.25, 3);
  source.layers.set(3);
  const matrix = authoredMatrix(source);

  const json = through(source.toJSON());
  expect(json.object.type).toBe("Points");
  expect(json.materials[0].type).toBe("PointsMaterial");
  expect(json.materials[0].size).toBe(2.5);
  expect(json.materials[0].sizeAttenuation).toBe(false);

  const reference = new T.ObjectLoader().parse(json);
  const asset = parseThreeObject(json);
  try {
    expect(reference.material.size).toBe(2.5);
    expect(reference.material.sizeAttenuation).toBe(false);
    expect(reference.material.color.getHex()).toBe(0x123456);

    const cloud = asset.root;
    expect(cloud).toBeInstanceOf(PointCloud);
    // PointMaterial extends StandardMaterial, so it keeps the standard pipeline
    // discriminant and carries its size on the material itself.
    expect(cloud.material.kind).toBe("standard");
    expect(cloud.material.size).toBe(2.5);
    expect(cloud.material.sizeAttenuation).toBe(false);
    expectLinearRgb(cloud.material.baseColor.slice(0, 3), 0x123456);
    expect(cloud.layers).toBe(8);
    cloud.transform.updateLocalMatrix();
    expectLocalMatrix(cloud.transform.localMatrix.elements, matrix);

    const written = writeThreeObject(cloud);
    expect(written.object.type).toBe("Points");
    expect(written.materials[0].type).toBe("PointsMaterial");
    expect(written.materials[0].size).toBe(2.5);
    expect(written.materials[0].sizeAttenuation).toBe(false);
    expect(written.materials[0].color).toBe(0x123456);

    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.type).toBe("Points");
    expect(reloaded.material.size).toBe(2.5);
    expect(reloaded.material.sizeAttenuation).toBe(false);
    expect(reloaded.material.color.getHex()).toBe(0x123456);
    expect(reloaded.layers.mask).toBe(8);
    expectLocalMatrix(reloaded.matrix.elements, matrix);
  } finally {
    asset.dispose();
  }
});

it("loads the legacy PointCloud record as points and writes it back as r187's Points", () => {
  const source = new T.Points(
    triangle(),
    new T.PointsMaterial({ color: 0x654321, size: 4 }),
  );
  const json = through(source.toJSON());
  // r187 still accepts the pre-rename spelling; `ObjectLoader` returns Points.
  json.object.type = "PointCloud";
  const reference = new T.ObjectLoader().parse(json);
  expect(reference.type).toBe("Points");
  expect(reference.isPoints).toBe(true);

  const asset = parseThreeObject(json);
  try {
    expect(asset.root).toBeInstanceOf(PointCloud);
    expect(asset.root.material.size).toBe(4);
    const written = writeThreeObject(asset.root);
    expect(written.object.type).toBe("Points");
    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.type).toBe("Points");
    expect(reloaded.material.size).toBe(4);
    expect(reloaded.material.color.getHex()).toBe(0x654321);
  } finally {
    asset.dispose();
  }
});

it("round-trips group render order and an Object3D that resets the enclosing scope", () => {
  const source = new T.Group();
  source.name = "ordered";
  source.renderOrder = -2.25;
  source.position.set(0.75, -1.5, 2.25);
  const nested = new T.Object3D();
  source.add(nested);
  const matrix = authoredMatrix(source);

  const json = through(source.toJSON());
  expect(json.object.type).toBe("Group");
  expect(json.object.renderOrder).toBe(-2.25);
  expect(json.object.matrix).toEqual(matrix);

  const reference = new T.ObjectLoader().parse(json);
  const asset = parseThreeObject(json);
  try {
    expect(reference.type).toBe("Group");
    expect(reference.renderOrder).toBe(-2.25);
    expectLocalMatrix(reference.matrix.elements, matrix);
    expect(asset.root).toBeInstanceOf(Group);
    expect(asset.root.groupRenderOrder).toBe(-2.25);

    const written = writeThreeObject(asset.root);
    expect(written.object.type).toBe("Group");
    expect(written.object.renderOrder).toBe(-2.25);
    // An Object3D child is a scope reset, so it is emitted as Object3D.
    expect(written.object.children[0].type).toBe("Object3D");

    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.type).toBe("Group");
    expect(reloaded.renderOrder).toBe(-2.25);
    expect(reloaded.children[0].type).toBe("Object3D");
    expectLocalMatrix(reloaded.matrix.elements, matrix);
  } finally {
    asset.dispose();
  }
});

it("round-trips a scene's background colour, linear fog and strengths", () => {
  const source = new T.Scene();
  source.name = "stage";
  source.background = new T.Color(0x224466);
  source.backgroundIntensity = 0.6;
  source.backgroundBlurriness = 0.15;
  source.environmentIntensity = 0.4;
  const fog = new T.Fog(0x334455, 1, 9);
  fog.name = "valley mist";
  source.fog = fog;
  source.add(
    new T.Mesh(triangle(), new T.MeshBasicMaterial({ color: 0xff0000 })),
  );

  const json = through(source.toJSON());
  expect(json.object.type).toBe("Scene");
  expect(json.object.background).toBe(0x224466);
  expect(json.object.fog).toEqual({
    type: "Fog",
    name: "valley mist",
    color: 0x334455,
    near: 1,
    far: 9,
  });
  expect(json.object.backgroundIntensity).toBe(0.6);
  expect(json.object.backgroundBlurriness).toBe(0.15);
  expect(json.object.environmentIntensity).toBe(0.4);

  const reference = new T.ObjectLoader().parse(json);
  const asset = parseThreeObject(json);
  try {
    expect(reference.background.getHex()).toBe(0x224466);
    expect(reference.fog.toJSON()).toEqual(json.object.fog);
    expect(reference.backgroundIntensity).toBe(0.6);
    expect(reference.backgroundBlurriness).toBe(0.15);
    expect(reference.environmentIntensity).toBe(0.4);

    const scene = asset.root;
    expect(scene).toBeInstanceOf(Scene);
    const fogRead = getSceneFog(scene);
    expect(fogRead.name).toBe("valley mist");
    expect(fogRead.kind).toBe("linear");
    expect(fogRead.near).toBe(1);
    expect(fogRead.far).toBe(9);
    expectLinearRgb(fogRead.color, 0x334455);

    setSceneBackgroundColor(scene, [0.5, 0, 0]);
    setSceneFog(scene, {
      name: "haze",
      kind: "exp2",
      color: [0.1, 0.2, 0.3],
      density: 0.0375,
    });
    const written = writeThreeObject(scene);
    expect(written.object.background).toBe(0xbc0000);
    expect(written.object.fog.type).toBe("FogExp2");
    expect(written.object.fog.name).toBe("haze");
    expect(written.object.fog.density).toBeCloseTo(0.0375, 9);

    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.type).toBe("Scene");
    expect(reloaded.background.getHex()).toBe(0xbc0000);
    // r187 only exposes the equation through `toJSON()`, not a `type` field.
    expect(reloaded.fog.toJSON().type).toBe("FogExp2");
    expect(reloaded.fog.name).toBe("haze");
    expect(reloaded.fog.density).toBeCloseTo(0.0375, 9);
    expect(reloaded.children[0].type).toBe("Mesh");
    expect(reloaded.children[0].material.color.getHex()).toBe(0xff0000);
  } finally {
    asset.dispose();
  }
});

it("round-trips two meshes that share one geometry, per-draw morph weights and the local matrix", () => {
  const geometry = triangle();
  geometry.morphAttributes.position = [
    new T.Float32BufferAttribute([0, 0, 0, 9, 0, 0, 0, 9, 0], 3),
  ];
  const material = new T.MeshBasicMaterial({ color: 0x00ff00 });
  const a = new T.Mesh(geometry, material);
  const b = new T.Mesh(geometry, material);
  a.morphTargetInfluences = [0.4];
  a.morphTargetDictionary = { bulge: 0 };
  b.morphTargetInfluences = [0.9];
  b.morphTargetDictionary = { bulge: 0 };
  a.position.set(1, 0, 0);
  b.position.set(-1, 0, 0);
  const root = new T.Group();
  root.position.set(1, 2, 3);
  root.rotation.z = 0.3;
  root.scale.set(2, 1, 1);
  root.add(a, b);
  const matrix = authoredMatrix(root);

  const json = through(root.toJSON());
  expect(json.object.children.map((c) => c.type)).toEqual(["Mesh", "Mesh"]);
  expect(json.object.children.map((c) => c.geometry)).toEqual([
    json.geometries[0].uuid,
    json.geometries[0].uuid,
  ]);
  expect(json.object.children[0].morphTargetInfluences).toEqual([0.4]);
  expect(json.object.children[1].morphTargetInfluences).toEqual([0.9]);

  const reference = new T.ObjectLoader().parse(json);
  const asset = parseThreeObject(json);
  try {
    expect(reference.children[0].geometry).toBe(reference.children[1].geometry);
    expect(reference.children[0].morphTargetInfluences[0]).toBeCloseTo(0.4, 6);
    expect(reference.children[1].morphTargetInfluences[0]).toBeCloseTo(0.9, 6);
    expectLocalMatrix(reference.matrix.elements, matrix);

    const written = writeThreeObject(asset.root);
    expect(written.object.children.map((c) => c.type)).toEqual([
      "Mesh",
      "Mesh",
    ]);
    // One shared geometry object, not one per draw.
    expect(written.geometries).toHaveLength(1);
    expect(written.object.children[0].geometry).toBe(
      written.object.children[1].geometry,
    );
    expect(written.object.children[0].morphTargetInfluences[0]).toBeCloseTo(
      0.4,
      6,
    );
    expect(written.object.children[1].morphTargetInfluences[0]).toBeCloseTo(
      0.9,
      6,
    );

    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.children[0].geometry).toBe(reloaded.children[1].geometry);
    expect(reloaded.children[0].geometry.morphAttributes.position).toHaveLength(
      1,
    );
    expect(reloaded.children[0].morphTargetInfluences[0]).toBeCloseTo(0.4, 6);
    expect(reloaded.children[1].morphTargetInfluences[0]).toBeCloseTo(0.9, 6);
    expect(reloaded.children[0].morphTargetDictionary).toEqual({ bulge: 0 });
    expectLocalMatrix(reloaded.matrix.elements, matrix);
  } finally {
    asset.dispose();
  }
});

it("keeps per-draw morph weights on lines and point clouds, not only surfaces", () => {
  const lineGeometry = polyline();
  lineGeometry.morphAttributes.position = [
    new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 2, 0, 0, 3, 0], 3),
  ];
  const line = new T.Line(lineGeometry, new T.LineBasicMaterial());
  line.morphTargetInfluences = [0.6];
  line.morphTargetDictionary = { bend: 0 };

  const pointGeometry = triangle();
  pointGeometry.morphAttributes.position = [
    new T.Float32BufferAttribute([0, 0, 0, 5, 0, 0, 0, 5, 0], 3),
  ];
  const cloud = new T.Points(pointGeometry, new T.PointsMaterial());
  cloud.morphTargetInfluences = [0.25];
  cloud.morphTargetDictionary = { pop: 0 };

  for (const [source, expected] of [
    [line, [{ bend: 0 }, 0.6]],
    [cloud, [{ pop: 0 }, 0.25]],
  ]) {
    const parsed = through(source.toJSON());
    expect(parsed.object.morphTargetInfluences).toHaveLength(1);
    const draw = parseThreeObject(parsed);
    try {
      const component = draw.root.getComponent(MorphWeights);
      expect(component).toBeDefined();
      expect(component.weights).toHaveLength(1);
      expect(component.weights[0]).toBeCloseTo(expected[1], 6);
      const written = writeThreeObject(draw.root);
      expect(written.object.morphTargetInfluences[0]).toBeCloseTo(
        expected[1],
        6,
      );
      expect(written.object.morphTargetDictionary).toEqual(expected[0]);
      const reloaded = new T.ObjectLoader().parse(through(written));
      expect(reloaded.morphTargetInfluences[0]).toBeCloseTo(expected[1], 6);
      expect(reloaded.morphTargetDictionary).toEqual(expected[0]);
    } finally {
      draw.dispose();
    }
  }
});

it("round-trips a skinned mesh's bind mode, bind matrix, skeleton id and shared rig", () => {
  const geometry = triangle();
  geometry.setAttribute(
    "skinIndex",
    new T.Uint16BufferAttribute([0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0], 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new T.Float32BufferAttribute([0.25, 0.75, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  const material = new T.MeshBasicMaterial({ color: 0x8899aa });
  const rootBone = new T.Bone();
  rootBone.name = "Root";
  const tip = new T.Bone();
  tip.name = "Tip";
  tip.position.y = 0.5;
  rootBone.add(tip);
  const scene = new T.Scene();
  const attached = new T.SkinnedMesh(geometry, material);
  const detached = new T.SkinnedMesh(geometry, material);
  attached.add(rootBone);
  attached.position.x = 0.4;
  detached.position.set(-0.6, 0.1, 0.3);
  scene.add(attached, detached);
  scene.updateMatrixWorld(true);
  const rig = new T.Skeleton([rootBone, tip]);
  attached.bind(rig, attached.matrixWorld);
  detached.bindMode = "detached";
  const bindMatrix = new T.Matrix4().makeTranslation(-0.5, 0.2, 0.1);
  detached.bind(rig, bindMatrix);

  const json = through(scene.toJSON());
  expect(json.skeletons).toHaveLength(1);
  expect(json.object.children.map((c) => c.bindMode)).toEqual([
    "attached",
    "detached",
  ]);
  expect(json.object.children[1].bindMatrix).toEqual(bindMatrix.toArray());
  expect(json.object.children[0].skeleton).toBe(json.skeletons[0].uuid);

  const reference = new T.ObjectLoader().parse(json);
  const asset = parseThreeObject(json);
  try {
    expect(reference.children[0].skeleton).toBe(reference.children[1].skeleton);
    expect(reference.children[1].bindMode).toBe("detached");
    expect(reference.children[1].bindMatrix.elements).toEqual(
      bindMatrix.elements,
    );
    expect(reference.children[0].skeleton.uuid).toBe(json.skeletons[0].uuid);
    expect(reference.children[0].skeleton.bones.map((b) => b.name)).toEqual([
      "Root",
      "Tip",
    ]);

    const written = writeThreeObject(asset.root);
    const skins = written.object.children;
    expect(skins.map((c) => c.type)).toEqual(["SkinnedMesh", "SkinnedMesh"]);
    expect(written.skeletons).toHaveLength(1);
    // The authored skeleton UUID survives, and both draws point at it.
    expect(written.skeletons[0].uuid).toBe(json.skeletons[0].uuid);
    expect(skins[0].skeleton).toBe(json.skeletons[0].uuid);
    expect(skins[1].skeleton).toBe(json.skeletons[0].uuid);
    expect(skins.map((c) => c.bindMode)).toEqual(["attached", "detached"]);
    expect(skins[1].bindMatrix).toEqual(bindMatrix.toArray());
    // One shared geometry across both skinned draws.
    expect(skins[0].geometry).toBe(skins[1].geometry);
    expect(written.geometries).toHaveLength(1);

    const reloaded = new T.ObjectLoader().parse(through(written));
    const [first, second] = reloaded.children;
    expect(first.skeleton).toBe(second.skeleton);
    expect(first.skeleton.uuid).toBe(json.skeletons[0].uuid);
    expect(second.bindMode).toBe("detached");
    expect(second.bindMatrix.elements).toEqual(bindMatrix.elements);
    expect(first.geometry).toBe(second.geometry);
    expect(first.skeleton.bones[1].name).toBe("Tip");
  } finally {
    asset.dispose();
  }
});

it("keeps an authored skeleton id when a native rig is exported for the first time", () => {
  const geometry = new BufferGeometry({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    indices: new Uint16Array([0, 1, 2]),
    joints: new Uint16Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    weights: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
  });
  const bone = new Bone();
  bone.name = "Solo";
  const mesh = new Mesh(geometry, new UnlitMaterial());
  mesh.skeleton = new Skeleton([bone]);
  const root = new Group();
  root.add(mesh, bone);
  const written = writeThreeObject(root);
  expect(written.skeletons[0].uuid).toBe("skeleton-" + mesh.id);
  const reloaded = new T.ObjectLoader().parse(through(written));
  expect(reloaded.children[0].bindMatrix.equals(new T.Matrix4())).toBe(true);
  expect(reloaded.children[0].skeleton.bones[0]).toBe(reloaded.children[1]);
});

it("fails on a missing required field instead of falling back to a Group", () => {
  // r187's `ObjectLoader` maps an unknown type to Object3D and keeps going; the
  // native reader refuses the record so a truncated file cannot load as a
  // featureless group that silently draws nothing.
  expect(() =>
    parseThreeObject({
      metadata: { version: 4.7, type: "Object" },
      object: {},
    }),
  ).toThrow();
  expect(() =>
    parseThreeObject({
      metadata: { version: 4.7, type: "Object" },
      object: { type: "Mesh", uuid: "mesh" },
    }),
  ).toThrow();
  const sprite = new T.Sprite(new T.SpriteMaterial());
  const record = through(sprite.toJSON());
  expect(() =>
    parseThreeObject({
      ...record,
      materials: [],
    }),
  ).toThrow();
});

it("keeps a shared geometry one object across a Sprite, Points and Mesh that reuse it", () => {
  // The points view borrows the triangle stream; a Mesh over the same geometry
  // must still share the single authored record after reload.
  const geometry = triangle();
  const material = new T.MeshBasicMaterial({ color: 0x445566 });
  const scene = new T.Scene();
  scene.add(
    new T.Points(geometry, new T.PointsMaterial()),
    new T.Mesh(geometry, material),
  );
  const json = through(scene.toJSON());
  expect(json.geometries).toHaveLength(1);
  const asset = parseThreeObject(json);
  try {
    const pointCloud = asset.root.children[0];
    const mesh = asset.root.children[1];
    const shared = asset.geometries.get(json.geometries[0].uuid);
    expect(shared).toBeDefined();
    // The point view is its own point-mode stream, but it borrows the shared
    // position array; the mesh uses the authored geometry object itself.
    expect(pointCloud.source.positions).toBe(shared.geometry.positions);
    expect(mesh.bindGeometry).toBe(shared.geometry);

    const written = writeThreeObject(asset.root);
    expect(written.object.children.map((c) => c.type)).toEqual([
      "Points",
      "Mesh",
    ]);
    expect(written.geometries).toHaveLength(1);
    expect(written.object.children[0].geometry).toBe(
      written.object.children[1].geometry,
    );
    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.children[0].type).toBe("Points");
    expect(reloaded.children[1].type).toBe("Mesh");
    expect(reloaded.children[0].geometry).toBe(reloaded.children[1].geometry);
    expect(
      reloaded.children[0].geometry.getAttribute("position").itemSize,
    ).toBe(3);
    expect([...reloaded.children[0].geometry.index.array]).toEqual([0, 1, 2]);
  } finally {
    asset.dispose();
  }
});

it("preserves a matrix-owned draw matrix and its authored pivot bit for bit", () => {
  const geometry = triangle();
  const source = new T.Mesh(geometry, new T.MeshBasicMaterial());
  source.pivot = new T.Vector3(2, -1, 0.5);
  source.matrixAutoUpdate = false;
  source.matrix
    .makeRotationFromEuler(new T.Euler(0.5, -0.25, 0.13))
    .setPosition(6, 7, 8);
  const authored = source.matrix.toArray();

  const json = through(source.toJSON());
  expect(json.object.matrixAutoUpdate).toBe(false);
  expect(json.object.pivot).toEqual([2, -1, 0.5]);
  expect(json.object.matrix).toEqual(authored);

  const reference = new T.ObjectLoader().parse(json);
  const asset = parseThreeObject(json);
  try {
    expect(reference.matrixAutoUpdate).toBe(false);
    expect(reference.matrix.toArray()).toEqual(authored);
    // r187 only decomposes the matrix when `matrixAutoUpdate` is true; a fixed
    // matrix keeps `position` at the origin and the matrix carries the pose.
    expect(reference.position.toArray()).toEqual([0, 0, 0]);
    expect(asset.root.transform.matrixAutoUpdate).toBe(false);
    expect(asset.root.transform.localMatrix.elements).toEqual(
      new Float64Array(authored),
    );

    const written = writeThreeObject(asset.root);
    expect(written.object.matrixAutoUpdate).toBe(false);
    expect(written.object.matrix).toEqual(authored);
    expect(written.object.pivot).toEqual([2, -1, 0.5]);
    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.matrixAutoUpdate).toBe(false);
    expect(reloaded.matrix.toArray()).toEqual(authored);
    expect(reloaded.pivot.toArray()).toEqual([2, -1, 0.5]);
    expect(
      resolveWorldTransform(asset.root).elements.every(Number.isFinite),
    ).toBe(true);
  } finally {
    asset.dispose();
  }
});
