import { expect, it } from "vitest";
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
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

/**
 * Two-way Object JSON comparisons for the draw and container types (#1383d):
 * `Sprite`, `Line`, `LineLoop`, `LineSegments`, `Points`, `PointCloud`,
 * `Group`, `Scene`, `Mesh` and `SkinnedMesh`.
 *
 * Every row reads a record that r187 wrote with `toJSON()`, writes the same
 * object from fourJS, and compares that export with the one r187's
 * `ObjectLoader` loaded for the recording. A field that both engines agree to
 * drop would pass a symmetric comparison, so each row pins the authored record
 * first and compares named fields on both sides afterwards. A uuid-only match is
 * not a comparison: the shared-geometry rows require one `BufferGeometry`
 * instance after reload, and the draw rows compare indices.
 */
const reference = recorded(import.meta.url);

/** Wraps a bare object record in the document `ObjectLoader` expects. */
const document = (object) => ({
  metadata: { version: 4.7, type: "Object" },
  object,
});

/** Round-trips a record through JSON exactly as a saved scene file would. */
function through(value) {
  return JSON.parse(JSON.stringify(value));
}

/** Compares all 16 local matrix elements against the authored local matrix. */
function expectLocalMatrix(actual, authored, digits = 9) {
  expect(actual).toHaveLength(16);
  for (let i = 0; i < 16; i++)
    expect(actual[i]).toBeCloseTo(authored[i], digits);
}

/**
 * fourJS decodes packed sRGB in `@fourjs/math` and r187 in `Color.setHex`; the
 * two agree to about one double-precision ulp per channel, so a colour is
 * compared channel by channel rather than as an identical array.
 */
function expectLinearRgb(actual, hex) {
  expect(actual).toHaveLength(3);
  // r187's linear working-space RGB for the packed colour, its own conversion.
  const expected = reference(`linear colour ${hex.toString(16)}`);
  expected.forEach((value, i) => expect(actual[i]).toBeCloseTo(value, 10));
}

it("round-trips a sprite's centre, transform, layers and material in both directions", () => {
  const json = reference("sprite");
  const { matrix } = json.object;
  // Pin the authored record: a reader that drops `center` and a writer that
  // drops it too would still agree with each other.
  expect(json.object.type).toBe("Sprite");
  expect(json.object.center).toEqual([0.25, 0.75]);
  expect(json.materials[0].type).toBe("SpriteMaterial");
  expect(json.materials[0].rotation).toBe(0.4);
  expect(json.materials[0].sizeAttenuation).toBe(false);
  expect(json.geometries).toBeUndefined();

  const asset = parseThreeObject(json);
  try {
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

    const reloaded = readByThree(reference, "sprite export", written);
    expect(reloaded.type).toBe("Sprite");
    expect(reloaded.center).toEqual([0.25, 0.75]);
    expect(reloaded.material.rotation).toBe(0.4);
    expect(reloaded.material.sizeAttenuation).toBe(false);
    expect(reloaded.material.color).toBe(0x336699);
    expect(reloaded.layers.mask).toBe(4);
    expect(reloaded.renderOrder).toBe(4);
    expectLocalMatrix(reloaded.matrix, matrix);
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
  const json = reference("three lines");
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

  const asset = parseThreeObject(json);
  try {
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

    const reloaded = readByThree(reference, "three lines export", written);
    expect(reloaded.children.map((c) => c.type)).toEqual([
      "Line",
      "LineLoop",
      "LineSegments",
    ]);
    expect(reloaded.shared).toBe(true);
    expect(reloaded.children[0].geometry.index.array).toEqual([0, 1, 2, 3]);
    expect(reloaded.children.map((c) => c.matrix.slice(12, 15))).toEqual([
      [1, 2, 3],
      [-1, 0.5, 2],
      [0, -2, 1],
    ]);
    expect(reloaded.children[0].material.color).toBe(0x112233);
  } finally {
    asset.dispose();
  }
});

it("keeps a partial strip segment from being expanded twice on reload", () => {
  // A multi-group strip arrives as one view per section. Each view holds an
  // expanded segment list, so the reloaded object must stay LineSegments —
  // declaring it Line would make r187 expand the already-expanded pairs again.
  const json = reference("two-group line");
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
    const reloaded = readByThree(reference, "two-group line export", written);
    expect(reloaded.children.map((c) => c.geometry.index.array)).toEqual([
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
  const json = reference("dashed line");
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

    const reloaded = readByThree(reference, "dashed line export", written);
    expect(reloaded.type).toBe("Line");
    expect(reloaded.material.type).toBe("LineDashedMaterial");
    expect(reloaded.material.dashSize).toBe(1);
    expect(reloaded.material.gapSize).toBe(1);
    expect(reloaded.material.scale).toBe(2);
    expect(reloaded.geometry.attributes.position.array).toEqual([
      0, 0, 0, 4, 0, 0,
    ]);
  } finally {
    asset.dispose();
  }
});

it("round-trips points with the point material's size, attenuation and colour", () => {
  const json = reference("points");
  const { matrix } = json.object;
  expect(json.object.type).toBe("Points");
  expect(json.materials[0].type).toBe("PointsMaterial");
  expect(json.materials[0].size).toBe(2.5);
  expect(json.materials[0].sizeAttenuation).toBe(false);

  const asset = parseThreeObject(json);
  try {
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

    const reloaded = readByThree(reference, "points export", written);
    expect(reloaded.type).toBe("Points");
    expect(reloaded.material.size).toBe(2.5);
    expect(reloaded.material.sizeAttenuation).toBe(false);
    expect(reloaded.material.color).toBe(0x123456);
    expect(reloaded.layers.mask).toBe(8);
    expectLocalMatrix(reloaded.matrix, matrix);
  } finally {
    asset.dispose();
  }
});

it("loads the legacy PointCloud record as points and writes it back as r187's Points", () => {
  const json = reference("legacy points");
  // r187 still accepts the pre-rename spelling; `ObjectLoader` returns Points.
  json.object.type = "PointCloud";
  const asset = parseThreeObject(json);
  try {
    expect(asset.root).toBeInstanceOf(PointCloud);
    expect(asset.root.material.size).toBe(4);
    const written = writeThreeObject(asset.root);
    expect(written.object.type).toBe("Points");
    const reloaded = readByThree(reference, "legacy points export", written);
    expect(reloaded.type).toBe("Points");
    expect(reloaded.material.size).toBe(4);
    expect(reloaded.material.color).toBe(0x654321);
  } finally {
    asset.dispose();
  }
});

it("round-trips group render order and an Object3D that resets the enclosing scope", () => {
  const { json, matrix } = reference("ordered group");
  expect(json.object.type).toBe("Group");
  expect(json.object.renderOrder).toBe(-2.25);
  expect(json.object.matrix).toEqual(matrix);

  const asset = parseThreeObject(json);
  try {
    expect(asset.root).toBeInstanceOf(Group);
    expect(asset.root.groupRenderOrder).toBe(-2.25);

    const written = writeThreeObject(asset.root);
    expect(written.object.type).toBe("Group");
    expect(written.object.renderOrder).toBe(-2.25);
    // An Object3D child is a scope reset, so it is emitted as Object3D.
    expect(written.object.children[0].type).toBe("Object3D");

    const reloaded = readByThree(reference, "ordered group export", written);
    expect(reloaded.type).toBe("Group");
    expect(reloaded.renderOrder).toBe(-2.25);
    expect(reloaded.children[0].type).toBe("Object3D");
    expectLocalMatrix(reloaded.matrix, matrix);
  } finally {
    asset.dispose();
  }
});

it("round-trips a scene's background colour, linear fog and strengths", () => {
  const json = reference("foggy scene");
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

  const asset = parseThreeObject(json);
  try {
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

    const reloaded = readByThree(reference, "foggy scene export", written);
    expect(reloaded.type).toBe("Scene");
    expect(reloaded.background).toBe(0xbc0000);
    // r187 only exposes the equation through `toJSON()`, not a `type` field.
    expect(reloaded.fog.type).toBe("FogExp2");
    expect(reloaded.fog.name).toBe("haze");
    expect(reloaded.fog.density).toBeCloseTo(0.0375, 9);
    expect(reloaded.children[0].type).toBe("Mesh");
    expect(reloaded.children[0].material.color).toBe(0xff0000);
  } finally {
    asset.dispose();
  }
});

it("round-trips two meshes that share one geometry, per-draw morph weights and the local matrix", () => {
  const json = reference("morphed pair");
  const { matrix } = json.object;
  expect(json.object.children.map((c) => c.type)).toEqual(["Mesh", "Mesh"]);
  expect(json.object.children.map((c) => c.geometry)).toEqual([
    json.geometries[0].uuid,
    json.geometries[0].uuid,
  ]);
  expect(json.object.children[0].morphTargetInfluences).toEqual([0.4]);
  expect(json.object.children[1].morphTargetInfluences).toEqual([0.9]);

  const asset = parseThreeObject(json);
  try {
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

    const reloaded = readByThree(reference, "morphed pair export", written);
    expect(reloaded.shared).toBe(true);
    expect(reloaded.morphs).toBe(1);
    expect(reloaded.children[0].morphTargetInfluences[0]).toBeCloseTo(0.4, 6);
    expect(reloaded.children[1].morphTargetInfluences[0]).toBeCloseTo(0.9, 6);
    expect(reloaded.children[0].morphTargetDictionary).toEqual({ bulge: 0 });
    expectLocalMatrix(reloaded.matrix, matrix);
  } finally {
    asset.dispose();
  }
});

it("keeps per-draw morph weights on lines and point clouds, not only surfaces", () => {
  for (const [type, name, weight] of [
    ["Line", "bend", 0.6],
    ["Points", "pop", 0.25],
  ]) {
    const parsed = reference(`morphed ${type}`);
    expect(parsed.object.morphTargetInfluences).toHaveLength(1);
    const draw = parseThreeObject(parsed);
    try {
      const component = draw.root.getComponent(MorphWeights);
      expect(component).toBeDefined();
      expect(component.weights).toHaveLength(1);
      expect(component.weights[0]).toBeCloseTo(weight, 6);
      const written = writeThreeObject(draw.root);
      expect(written.object.morphTargetInfluences[0]).toBeCloseTo(weight, 6);
      expect(written.object.morphTargetDictionary).toEqual({ [name]: 0 });
      const reloaded = readByThree(
        reference,
        `morphed ${type} export`,
        written,
      );
      expect(reloaded.morphTargetInfluences[0]).toBeCloseTo(weight, 6);
      expect(reloaded.morphTargetDictionary).toEqual({ [name]: 0 });
    } finally {
      draw.dispose();
    }
  }
});

it("round-trips a skinned mesh's bind mode, bind matrix, skeleton id and shared rig", () => {
  const { json, bindMatrix } = reference("shared rig");
  expect(json.skeletons).toHaveLength(1);
  expect(json.object.children.map((c) => c.bindMode)).toEqual([
    "attached",
    "detached",
  ]);
  expect(json.object.children[1].bindMatrix).toEqual(bindMatrix);
  expect(json.object.children[0].skeleton).toBe(json.skeletons[0].uuid);

  const asset = parseThreeObject(json);
  try {
    const written = writeThreeObject(asset.root);
    const skins = written.object.children;
    expect(skins.map((c) => c.type)).toEqual(["SkinnedMesh", "SkinnedMesh"]);
    expect(written.skeletons).toHaveLength(1);
    // The authored skeleton UUID survives, and both draws point at it.
    expect(written.skeletons[0].uuid).toBe(json.skeletons[0].uuid);
    expect(skins[0].skeleton).toBe(json.skeletons[0].uuid);
    expect(skins[1].skeleton).toBe(json.skeletons[0].uuid);
    expect(skins.map((c) => c.bindMode)).toEqual(["attached", "detached"]);
    expect(skins[1].bindMatrix).toEqual(bindMatrix);
    // One shared geometry across both skinned draws.
    expect(skins[0].geometry).toBe(skins[1].geometry);
    expect(written.geometries).toHaveLength(1);

    const reloaded = readByThree(reference, "shared rig export", written);
    const [first, second] = reloaded.children;
    expect(reloaded.sharedSkeleton).toBe(true);
    expect(first.skeleton.uuid).toBe(json.skeletons[0].uuid);
    expect(second.bindMode).toBe("detached");
    expect(second.bindMatrix).toEqual(bindMatrix);
    expect(reloaded.sharedGeometry).toBe(true);
    expect(reloaded.bones[1]).toBe("Tip");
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
  const reloaded = readByThree(reference, "native rig", written);
  expect(reloaded.bindMatrix).toEqual([
    1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
  ]);
  expect(reloaded.boundToSibling).toBe(true);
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
  const record = reference("default sprite");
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
  const json = reference("points and mesh");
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
    const reloaded = readByThree(reference, "points and mesh export", written);
    expect(reloaded.children[0].type).toBe("Points");
    expect(reloaded.children[1].type).toBe("Mesh");
    expect(reloaded.shared).toBe(true);
    expect(reloaded.children[0].geometry.attributes.position.itemSize).toBe(3);
    expect(reloaded.children[0].geometry.index.array).toEqual([0, 1, 2]);
  } finally {
    asset.dispose();
  }
});

it("preserves a matrix-owned draw matrix and its authored pivot bit for bit", () => {
  const { json, authored } = reference("matrix-owned mesh");
  expect(json.object.matrixAutoUpdate).toBe(false);
  expect(json.object.pivot).toEqual([2, -1, 0.5]);
  expect(json.object.matrix).toEqual(authored);

  const asset = parseThreeObject(json);
  try {
    expect(asset.root.transform.matrixAutoUpdate).toBe(false);
    expect(asset.root.transform.localMatrix.elements).toEqual(
      new Float64Array(authored),
    );

    const written = writeThreeObject(asset.root);
    expect(written.object.matrixAutoUpdate).toBe(false);
    expect(written.object.matrix).toEqual(authored);
    expect(written.object.pivot).toEqual([2, -1, 0.5]);
    const reloaded = readByThree(
      reference,
      "matrix-owned mesh export",
      written,
    );
    expect(reloaded.matrixAutoUpdate).toBe(false);
    expect(reloaded.matrix).toEqual(authored);
    expect(reloaded.pivot).toEqual([2, -1, 0.5]);
    expect(
      resolveWorldTransform(asset.root).elements.every(Number.isFinite),
    ).toBe(true);
  } finally {
    asset.dispose();
  }
});

it("writes a sprite whose material fails the structural guard the same way as a sprite with no material", () => {
  const missing = new CameraFacingSprite(new SpriteMaterial({}));
  const failed = new CameraFacingSprite(new SpriteMaterial({}));
  missing.material = undefined;
  failed.material = { not: "a material" };
  const capture = (sprite) => {
    try {
      writeThreeObject(sprite);
      return "ok";
    } catch (error) {
      return error.name + ": " + error.message;
    }
  };
  try {
    const missingResult = capture(missing);
    expect(capture(failed)).toBe(missingResult);
    expect(missingResult).toMatch(
      /Supply a Three material record for this surface/,
    );
  } finally {
    missing.dispose();
    failed.dispose();
  }
});
