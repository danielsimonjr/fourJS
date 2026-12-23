import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { Matrix4, Vector3 } from "@fourjs/math";
import { UnlitMaterial } from "@fourjs/materials";
import { BatchedMesh } from "@fourjs/render";
import {
  Bone,
  Group,
  LOD,
  PerspectiveCamera,
  Scene,
  resolveWorldTransform,
} from "@fourjs/scene";
import { parseThreeObject, writeThreeObject } from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const reference = recorded(import.meta.url);

/** Wraps a bare r187 object record in the document `ObjectLoader` expects. */
const document = (object) => ({
  metadata: { version: 4.7, type: "Object" },
  object,
});

/** Round-trips a record through JSON exactly as a saved scene file would. */
function saved(object) {
  return JSON.parse(JSON.stringify(document(object)));
}

/** Copy a record through JSON, as a saved scene file would. */
function through(json) {
  return JSON.parse(JSON.stringify(json));
}

/**
 * r187 stores instance matrices in a `Float32Array`, so a round trip through
 * fourJS's decomposed position/quaternion/scale costs about one float32 ulp per
 * component. Six digits is that bound; the translation column is exact.
 */
function expectInstanceMatrix(actual, expected, digits = 6) {
  expect(actual).toHaveLength(expected.length);
  for (let i = 0; i < expected.length; i++)
    expect(actual[i]).toBeCloseTo(expected[i], digits);
}

it("round-trips instance matrices, colours, geometry sharing and morph weights for InstancedMesh", () => {
  const colors = [
    [0.25, 0.5, 0.75],
    [0.125, 1, 0.375],
    [0.875, 0.0625, 0.5],
  ];
  // An r187 InstancedMesh with a translation, a rotation and a scale.
  const { json, matrices, geometry } = reference("instanced mesh");
  // Pin the authored record so a reader that silently drops a field cannot
  // still agree with a writer that drops the same field.
  expect(json.object.count).toBe(3);
  expect(json.object.instanceMatrix.array).toHaveLength(48);
  expect(json.object.instanceColor.array).toHaveLength(9);
  expect(json.object.morphTargetInfluences).toEqual([0.4375]);
  expect(json.object.morphTargetDictionary).toEqual({ bulge: 0 });

  const asset = parseThreeObject(json);
  try {
    // Native side: one host with one child draw per instance, all sharing the
    // single imported geometry object and one material.
    expect(asset.root).toBeInstanceOf(Group);
    expect(asset.root.children).toHaveLength(3);
    const shared = asset.geometries.get(geometry)?.geometry;
    expect(shared).toBeInstanceOf(BufferGeometry);
    for (const child of asset.root.children) {
      expect(child.bindGeometry ?? child.geometry).toBe(shared);
      expect(child.morphTargetWeights[0]).toBe(Math.fround(0.4375));
    }
    for (const [i, expected] of matrices.entries())
      expectInstanceMatrix(
        asset.root.children[i].transform.localMatrix.elements,
        expected,
      );
    expect(asset.root.layers).toBe(4);
    expect(asset.root.children.every((c) => c.layers === 4)).toBe(true);

    const written = writeThreeObject(asset.root);
    const output = written.object;
    expect(output.type).toBe("InstancedMesh");
    expect(output.count).toBe(3);
    expect(output.castShadow).toBe(true);
    expect(output.receiveShadow).toBe(true);
    expect(output.frustumCulled).toBe(false);
    expect(output.renderOrder).toBe(3);
    expect(output.instanceMatrix.array).toHaveLength(48);
    expect(output.instanceColor.array).toHaveLength(9);
    expect(output.morphTargetInfluences).toEqual([0.4375]);
    expect(output.morphTargetDictionary).toEqual({ bulge: 0 });
    // One geometry record for all three instances, not one per child.
    expect(written.geometries).toHaveLength(1);
    expect(output.geometry).toBe(written.geometries[0].uuid);

    const reloaded = readByThree(reference, "instanced mesh export", written);
    expect(reloaded.isInstancedMesh).toBe(true);
    expect(reloaded.count).toBe(3);
    for (const [i, expected] of matrices.entries())
      expectInstanceMatrix(reloaded.matrices[i], expected);
    for (const [i, rgb] of colors.entries())
      expect(reloaded.colors[i]).toEqual(rgb.map((v) => Math.fround(v)));
    expect(reloaded.morphTargetInfluences).toEqual([0.4375]);
    expect(reloaded.morphTargetDictionary).toEqual({ bulge: 0 });
    expect(reloaded.geometry.morphAttributes.position[0].array).toEqual(
      new Float32Array([0, 0, 0, 3, 0, 0, 0, 3, 0]),
    );
    expect(reloaded.layers.mask).toBe(4);
    expect(reloaded.castShadow).toBe(true);
    expect(reloaded.receiveShadow).toBe(true);
    expect(reloaded.frustumCulled).toBe(false);
    expect(reloaded.renderOrder).toBe(3);
  } finally {
    asset.dispose();
  }
});

it("distinguishes an allocated all-white instanceColor table from an absent one", () => {
  for (const [color, expected] of [
    ["plain", false],
    ["white", true],
  ]) {
    // r187 allocates the table on the first setColorAt, so all-white is still authored data.
    const json = reference(`${color} instances`);
    const asset = parseThreeObject(json);
    try {
      const written = writeThreeObject(asset.root);
      expect(written.object.instanceColor !== undefined).toBe(expected);
      // The color of each instance that r187 reads, or null without a table.
      const reloaded = readByThree(
        reference,
        `${color} instances export`,
        written,
      );
      expect(reloaded).toEqual(
        expected
          ? [
              [1, 1, 1],
              [1, 1, 1],
            ]
          : null,
      );
    } finally {
      asset.dispose();
    }
  }
});

it("rejects an instance count or matrix table that disagrees with itself", () => {
  const json = reference("two default instances");
  expect(() => parseThreeObject(through(json))).not.toThrow();
  const truncated = through(json);
  truncated.object.instanceMatrix.array =
    truncated.object.instanceMatrix.array.slice(0, 16);
  expect(() => parseThreeObject(truncated)).toThrow(RangeError);
  const wrongWidth = through(json);
  wrongWidth.object.instanceMatrix.itemSize = 9;
  expect(() => parseThreeObject(wrongWidth)).toThrow(RangeError);
  const badColor = through(json);
  badColor.object.instanceColor = {
    itemSize: 4,
    array: [1, 1, 1, 1],
    normalized: false,
  };
  expect(() => parseThreeObject(badColor)).toThrow(RangeError);
});

/**
 * An r187 batch whose reserved spans, sparse instance IDs and RGBA colours all
 * carry authored data. `a` is translated and `b`, which is hidden, is rotated by
 * 0.625 about Y.
 */
const authoredBatch = () => reference("authored batch");

it("round-trips batch capacity, per-instance geometry, transforms, visibility and colours", () => {
  const { json, rotation, first, second, a, b, removed } = authoredBatch();
  const translation = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3.5, -2, 11, 1];
  // Pin the r187 record fields the packet names before either loader runs.
  expect(json.object.maxInstanceCount).toBe(5);
  expect(json.object.maxVertexCount).toBe(64);
  expect(json.object.maxIndexCount).toBe(96);
  expect(json.object.geometryInfo).toHaveLength(2);
  expect(json.object.geometryInfo[0].start).toBe(0);
  expect(json.object.geometryInfo[0].count).toBe(3);
  expect(json.object.geometryInfo[1].start).toBe(3);
  expect(json.object.geometryInfo[1].count).toBe(6);
  // r187's own record keeps the last geometry and visibility on a deleted
  // instance; only `active` marks it dead. fourJS writes a bare hole instead,
  // because a reloaded batch has no live entry to read them from.
  expect(json.object.instanceInfo[removed].active).toBe(false);

  const asset = parseThreeObject(json);
  try {
    const imported = asset.root;
    expect(imported).toBeInstanceOf(BatchedMesh);
    expect(imported.geometryCount).toBe(2);
    expect(imported.instanceCount).toBe(2);
    expect(imported.getGeometryIdAt(a)).toBe(first);
    expect(imported.getGeometryIdAt(b)).toBe(second);
    expect(() => imported.getGeometryIdAt(removed)).toThrow(RangeError);
    expect(imported.getVisibleAt(b)).toBe(false);
    expect(imported.sortMode).toBe("none");
    expect(imported.perObjectFrustumCulled).toBe(false);
    expect(imported.getColorAt(a).slice(0, 3)).toEqual(
      [0.2, 0.4, 0.6].map((v) => Math.fround(v)),
    );
    expectInstanceMatrix(
      imported.getMatrixAt(a, new Matrix4()).elements,
      translation,
    );

    const written = writeThreeObject(imported);
    const output = written.object;
    expect(output.type).toBe("BatchedMesh");
    expect(output.maxInstanceCount).toBe(5);
    expect(output.maxVertexCount).toBe(64);
    expect(output.maxIndexCount).toBe(96);
    expect(output.perObjectFrustumCulled).toBe(false);
    expect(output.sortObjects).toBe(false);
    expect(output.geometryInfo).toHaveLength(2);
    expect(output.geometryInfo[0]).toMatchObject({
      vertexStart: 0,
      vertexCount: 3,
      reservedVertexCount: 3,
      indexStart: 0,
      indexCount: 3,
      reservedIndexCount: 3,
      start: 0,
      count: 3,
      active: true,
    });
    expect(output.geometryInfo[1]).toMatchObject({
      vertexStart: 3,
      vertexCount: 4,
      indexStart: 3,
      indexCount: 6,
      start: 3,
      count: 6,
      active: true,
    });
    expect(output.instanceInfo).toEqual([
      { visible: true, active: true, geometryIndex: 0 },
      { visible: false, active: false, geometryIndex: -1 },
      { visible: false, active: true, geometryIndex: 1 },
    ]);
    expect(output.availableInstanceIds).toEqual([removed]);
    expect(output.availableGeometryIds).toEqual([]);
    expect(output.nextVertexStart).toBe(7);
    expect(output.nextIndexStart).toBe(9);
    expect(output.geometryCount).toBe(2);
    expect(output.geometryInitialized).toBe(true);

    // The three data textures are embedded image records, not dangling UUIDs.
    const textureIds = [
      output.matricesTexture.uuid,
      output.indirectTexture.uuid,
      output.colorsTexture.uuid,
    ];
    expect(new Set(textureIds).size).toBe(3);
    for (const texture of [
      output.matricesTexture,
      output.indirectTexture,
      output.colorsTexture,
    ]) {
      const image = written.images.find((i) => i.uuid === texture.image);
      expect(image).toBeDefined();
      expect(image.url.width * image.url.height).toBeGreaterThan(0);
    }
    // r187 packs four matrix texels per instance and one RGBA texel per colour,
    // so the two tables are sized by different rules (5 instances: 8x8 and 3x3).
    const imageOf = (texture) =>
      written.images.find((i) => i.uuid === texture.image);
    expect(imageOf(output.matricesTexture).url.width).toBe(8);
    expect(imageOf(output.matricesTexture).url.height).toBe(8);
    expect(imageOf(output.indirectTexture).url.width).toBe(3);
    expect(imageOf(output.colorsTexture).url.width).toBe(3);
    expect(imageOf(output.colorsTexture).url.height).toBe(3);

    const reloaded = readByThree(reference, "authored batch export", written);
    expect(reloaded.isBatchedMesh).toBe(true);
    expect(reloaded.maxInstanceCount).toBe(5);
    // r187 exposes only `maxInstanceCount`; the vertex and index capacities
    // live in its private `_maxVertexCount`/`_maxIndexCount` fields.
    expect(reloaded._maxVertexCount).toBe(64);
    expect(reloaded._maxIndexCount).toBe(96);
    expect(reloaded.instanceCount).toBe(2);
    expect(reloaded._geometryCount).toBe(2);
    expect(reloaded.perObjectFrustumCulled).toBe(false);
    expect(reloaded.sortObjects).toBe(false);
    expect(reloaded.geometryIds).toEqual([first, second]);
    expect(reloaded.visible).toBe(false);
    expect(reloaded.color).toEqual([0.2, 0.4, 0.6].map((v) => Math.fround(v)));
    expectInstanceMatrix(reloaded.matrices[0], translation);
    expectInstanceMatrix(reloaded.matrices[1], rotation);
    expect(reloaded.ranges[0]).toMatchObject({
      vertexStart: 0,
      vertexCount: 3,
      indexStart: 0,
      indexCount: 3,
      start: 0,
      count: 3,
    });
    expect(reloaded.ranges[1]).toMatchObject({
      vertexStart: 3,
      vertexCount: 4,
      indexStart: 3,
      indexCount: 6,
      start: 3,
      count: 6,
    });
  } finally {
    asset.dispose();
  }
});

it("keeps every packed vertex and index so a reloaded batch draws the same primitives", () => {
  const { json, a, b } = authoredBatch();
  const asset = parseThreeObject(json);
  try {
    const written = writeThreeObject(asset.root);
    const geometry = written.geometries[0];
    expect(geometry.data.attributes.position.array).toHaveLength(7 * 3);
    expect(geometry.data.index.array).toEqual([0, 1, 2, 3, 4, 5, 3, 5, 6]);
    // A reloaded r187 batch reads its indices back through the packed record.
    const reloaded = readByThree(reference, "packed vertices", written);
    expect(reloaded.vertices).toBe(7);
    expect(reloaded.indices).toBe(9);
    expect(reloaded.matrices[0].slice(12, 15)).toEqual([3.5, -2, 11]);
    expect(reloaded.matrices[1][0]).toBeCloseTo(Math.cos(0.625), 6);
  } finally {
    asset.dispose();
  }
});

it("writes a natively authored fourJS batch that r187 can load and draw", () => {
  const triangleGeometry = new BufferGeometry({
      positions: new Float32Array([0, 0, 0, 4, 0, 0, 0, 4, 0]),
      indices: new Uint16Array([0, 1, 2]),
    }),
    quadGeometry = new BufferGeometry({
      positions: new Float32Array([0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0]),
      indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
    }),
    material = new UnlitMaterial({ color: [0.1, 0.7, 0.4, 1] }),
    batch = new BatchedMesh(material);
  try {
    const first = batch.addGeometry(triangleGeometry),
      second = batch.addGeometry(quadGeometry),
      a = batch.addInstance(first),
      b = batch.addInstance(second);
    batch.setMatrixAt(a, new Matrix4().makeTranslation(1, 2, 3));
    batch.setMatrixAt(b, new Matrix4().makeScale(2, 2, 2));
    batch.setVisibleAt(b, false);
    batch.setColorAt(a, [0.5, 0.25, 0.125, 1]);
    batch.perObjectFrustumCulled = true;

    const written = writeThreeObject(batch);
    const output = written.object;
    expect(output.type).toBe("BatchedMesh");
    expect(output.maxInstanceCount).toBe(2);
    expect(output.maxVertexCount).toBe(7);
    expect(output.maxIndexCount).toBe(9);
    expect(output.perObjectFrustumCulled).toBe(true);
    expect(output.sortObjects).toBe(true);
    expect(
      output.geometryInfo.map((info) => [
        info.vertexStart,
        info.start,
        info.count,
      ]),
    ).toEqual([
      [0, 0, 3],
      [3, 3, 6],
    ]);
    expect(output.instanceInfo).toEqual([
      { visible: true, active: true, geometryIndex: 0 },
      { visible: false, active: true, geometryIndex: 1 },
    ]);

    const reloaded = readByThree(reference, "native batch", written);
    expect(reloaded.isBatchedMesh).toBe(true);
    expect(reloaded.instanceCount).toBe(2);
    expect(reloaded.counts).toEqual([3, 6]);
    expect(reloaded.visible).toBe(false);
    expect(reloaded.color).toEqual([0.5, 0.25, 0.125, 1]);
    expectInstanceMatrix(
      reloaded.matrices[0],
      new Matrix4().makeTranslation(1, 2, 3).elements,
    );
    expectInstanceMatrix(
      reloaded.matrices[1],
      new Matrix4().makeScale(2, 2, 2).elements,
    );
    // fourJS material colours cross 8-bit sRGB packing on export the same way
    // every other material record does; the green channel dominates.
    const [red, green, blue] = reloaded.material.color;
    expect(green).toBeGreaterThan(red);
    expect(green).toBeGreaterThan(blue);
  } finally {
    batch.dispose();
    triangleGeometry.dispose();
    quadGeometry.dispose();
  }
});

it("documents that a batch cannot carry per-instance morph weights, which r187 never serializes", () => {
  // `InstancedMesh.morphTexture` holds the per-instance table and
  // `Object3D.toJSON` has no branch for it, so an r187 record has no field to
  // read or write. A batch therefore only ever round-trips rigid shapes.
  const json = reference("instance morph texture");
  expect(json.object.morphTexture).toBeUndefined();
  for (const key of Object.keys(json.object))
    expect(key).not.toMatch(/morphTexture/);

  const asset = parseThreeObject(json);
  try {
    expect(writeThreeObject(asset.root).object.morphTexture).toBeUndefined();
  } finally {
    asset.dispose();
  }
});

it("refuses to pack a batch that mixes indexed and unindexed shapes into one index buffer", () => {
  const indexed = new BufferGeometry({
      positions: new Float32Array([0, 0, 0, 4, 0, 0, 0, 4, 0]),
      indices: new Uint16Array([0, 1, 2]),
    }),
    loose = new BufferGeometry({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    }),
    batch = new BatchedMesh(new UnlitMaterial());
  try {
    const a = batch.addGeometry(indexed),
      b = batch.addGeometry(loose);
    batch.addInstance(a);
    batch.addInstance(b);
    expect(() => writeThreeObject(batch)).toThrow(/one packed index buffer/);
  } finally {
    batch.dispose();
    indexed.dispose();
    loose.dispose();
  }
});

it("refuses a batch whose instances of one geometry disagree about the shared draw range", () => {
  const geometry = new BufferGeometry({
      positions: new Float32Array([0, 0, 0, 4, 0, 0, 0, 4, 0, 4, 4, 0]),
      indices: new Uint16Array([0, 1, 2, 1, 3, 2]),
    }),
    batch = new BatchedMesh(new UnlitMaterial());
  try {
    const id = batch.addGeometry(geometry),
      a = batch.addInstance(id),
      b = batch.addInstance(id);
    batch.setDrawRangeAt(a, 0, 3);
    batch.setDrawRangeAt(b, 3, 3);
    expect(() => writeThreeObject(batch)).toThrow(
      /one draw range per geometry/,
    );
  } finally {
    batch.dispose();
    geometry.dispose();
  }
});

it("round-trips every LOD level, its hysteresis and autoUpdate through both loaders", () => {
  // An r187 LOD with two meshes and a group as its levels, at (1, 2, 3).
  // `levels` holds the UUID, distance and hysteresis of each level.
  const { json, levels } = reference("three levels");
  expect(json.object.type).toBe("LOD");
  expect(json.object.autoUpdate).toBe(false);
  expect(json.object.levels).toEqual(
    levels.map(([object, distance, hysteresis]) => ({
      object,
      distance,
      hysteresis,
    })),
  );

  const asset = parseThreeObject(json);
  try {
    expect(asset.root).toBeInstanceOf(LOD);
    expect(asset.root.autoUpdate).toBe(false);
    expect(
      asset.root.levels.map((level) => [
        level.node.id,
        level.distance,
        level.hysteresis,
      ]),
    ).toEqual(levels);
    expect(asset.root.levels.map((level) => level.node.name)).toEqual([
      "level-0",
      "level-12.5",
      "level-40",
    ]);
    const written = writeThreeObject(asset.root);
    expect(written.object.type).toBe("LOD");
    expect(written.object.autoUpdate).toBe(false);
    expect(written.object.levels).toEqual(
      levels.map(([object, distance, hysteresis]) => ({
        object,
        distance,
        hysteresis,
      })),
    );
    const distances = [0, 5, 12.4, 12.6, 39, 41];
    const reloaded = readByThree(reference, "three levels export", written);
    expect(reloaded.isLOD).toBe(true);
    expect(reloaded.autoUpdate).toBe(false);
    expect(reloaded.levels).toEqual(levels);
    expect(reloaded.position).toEqual([1, 2, 3]);

    // The shared selection maths: every authored distance picks the same level
    // on the reloaded r187 LOD as on the fourJS one.
    // `autoUpdate` is false on both sides, so the comparison forces a
    // selection instead of letting each engine keep its frozen level.
    const nativeCamera = new PerspectiveCamera();
    for (const [i, distance] of distances.entries()) {
      const nativeSelected = asset.root.selectForView(
        nativeCamera,
        distance,
        true,
      );
      expect(reloaded.selected[i]).toBe(nativeSelected.id);
    }
  } finally {
    asset.dispose();
  }
});

it("matches r187 LOD.toJSON for autoUpdate true and false without rewriting child visibility", () => {
  for (const autoUpdate of [true, false]) {
    const json = reference(`autoUpdate ${autoUpdate}`);
    expect(json.object.autoUpdate).toBe(autoUpdate);
    expect(json.object.children.map((child) => child.visible)).toEqual([
      true,
      true,
    ]);
    const asset = parseThreeObject(json);
    try {
      expect(asset.root.autoUpdate).toBe(autoUpdate);
      const written = writeThreeObject(asset.root);
      expect(written.object.autoUpdate).toBe(autoUpdate);
      expect(written.object.children.map((child) => child.visible)).toEqual([
        true,
        true,
      ]);
      const reloaded = readByThree(
        reference,
        `autoUpdate ${autoUpdate} export`,
        written,
      );
      expect(reloaded.autoUpdate).toBe(autoUpdate);
      expect(reloaded.visible).toEqual([true, true]);
    } finally {
      asset.dispose();
    }
  }
});

it("keeps autoUpdate true and hysteresis zero when the r187 record is minimal", () => {
  const { json, only } = reference("minimal levels");
  expect(json.object.autoUpdate).toBe(true);
  expect(json.object.levels).toEqual([
    { object: only, distance: 0, hysteresis: 0 },
  ]);
  const asset = parseThreeObject(json);
  try {
    expect(asset.root.autoUpdate).toBe(true);
    expect(asset.root.levels).toHaveLength(1);
    expect(asset.root.levels[0].hysteresis).toBe(0);
    const written = writeThreeObject(asset.root);
    expect(written.object.autoUpdate).toBe(true);
    expect(written.object.levels[0]).toEqual({
      object: only,
      distance: 0,
      hysteresis: 0,
    });
  } finally {
    asset.dispose();
  }
});

it("rejects an LOD level that names a node outside the grouped children", () => {
  const json = saved(reference("empty levels"));
  json.object.levels = [{ object: "not-a-child", distance: 0, hysteresis: 0 }];
  expect(() => parseThreeObject(through(json))).toThrow(RangeError);
});

it("round-trips the Bone transform and parent/child hierarchy through both loaders", () => {
  // An r187 chain of three bones, from the hip down, with each bone's local
  // matrix and world position.
  const { json, bones } = reference("bones");
  expect(json.object.type).toBe("Bone");
  expect(json.object.children[0].type).toBe("Bone");
  expect(json.object.children[0].children[0].type).toBe("Bone");

  const asset = parseThreeObject(json);
  try {
    expect(asset.root).toBeInstanceOf(Bone);
    const nativeKnee = asset.root.children[0];
    const nativeAnkle = nativeKnee.children[0];
    expect(nativeKnee).toBeInstanceOf(Bone);
    expect(nativeAnkle).toBeInstanceOf(Bone);
    expect([asset.root.name, nativeKnee.name, nativeAnkle.name]).toEqual([
      "hip",
      "knee",
      "ankle",
    ]);

    // The transform: r187's local matrix against the native decomposed local
    // matrix, on every bone in the chain.
    const nodes = [asset.root, nativeKnee, nativeAnkle];
    for (const [b, node] of nodes.entries()) {
      node.transform.updateLocalMatrix();
      for (let i = 0; i < 16; i++)
        expect(node.transform.localMatrix.elements[i]).toBeCloseTo(
          bones[b].matrix[i],
          12,
        );
    }
    // World transforms agree too, so the hierarchy is wired the same way.
    for (const [b, node] of nodes.entries()) {
      const expected = bones[b].world;
      const actual = resolveWorldTransform(node).elements;
      for (let i = 0; i < 3; i++)
        expect(actual[12 + i]).toBeCloseTo(expected[i], 9);
    }

    const written = writeThreeObject(asset.root);
    expect(written.object.type).toBe("Bone");
    expect(written.object.name).toBe("hip");
    expect(written.object.children[0].type).toBe("Bone");
    expect(written.object.children[0].children[0].type).toBe("Bone");
    const reloaded = readByThree(reference, "bones export", written);
    expect(reloaded.map((bone) => [bone.isBone, bone.name])).toEqual([
      [true, "hip"],
      [true, "knee"],
      [true, "ankle"],
    ]);
    for (const [i, { matrix: expected }] of bones.entries()) {
      for (let k = 0; k < 16; k++)
        expect(reloaded[i].matrix[k]).toBeCloseTo(expected[k], 6);
    }
  } finally {
    asset.dispose();
  }
});

/** An r187 scene of one bone with a pivot, frozen at a translation of (5, -6, 7). */
const fixedBone = () => reference("fixed bone");
const fixedMatrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, -6, 7, 1];

it("keeps a bone under a fixed matrix and inside a scene export", () => {
  const json = fixedBone();
  const asset = parseThreeObject(json);
  try {
    expect(asset.root.children[0]).toBeInstanceOf(Bone);
    expect(asset.root.children[0].transform.matrixAutoUpdate).toBe(false);
    const written = writeThreeObject(asset.root);
    expect(written.object.children[0].type).toBe("Bone");
    expect(written.object.children[0].matrixAutoUpdate).toBe(false);
    expect(written.object.children[0].pivot).toEqual([1, 0, -1]);
    const matrix = readByThree(reference, "fixed bone export", written);
    for (let i = 0; i < 16; i++)
      expect(matrix[i]).toBeCloseTo(fixedMatrix[i], 6);
  } finally {
    asset.dispose();
  }
});

it("documents that an InstancedMesh draw range is not in r187's Object JSON at all", () => {
  // `BufferGeometry.toJSON` writes attributes, index, groups, morphs and
  // bounding volumes — never `drawRange`, and `BufferGeometryLoader` has no
  // branch that reads one back. So a truncated draw range cannot survive either
  // direction, and fourJS must not invent a field r187 would drop.
  const { json, geometry } = reference("instances with a draw range");
  expect(json.object.drawRange).toBeUndefined();
  expect(json.geometries[0].data.drawRange).toBeUndefined();
  expect(JSON.stringify(json)).not.toContain("drawRange");

  const asset = parseThreeObject(json);
  try {
    expect(asset.geometries.get(geometry).geometry.drawRange.count).toBe(
      Infinity,
    );
    const written = writeThreeObject(asset.root);
    expect(written.object.drawRange).toBeUndefined();
    expect(JSON.stringify(written)).not.toContain("drawRange");
    // r187 reads back the full primitive set, matching what it wrote.
    const drawn = readByThree(
      reference,
      "instances without a draw range",
      written,
    );
    expect(drawn).toBe(true);
  } finally {
    asset.dispose();
  }
});

it("documents that the writer emits its own geometry UUIDs while keeping one shared object", () => {
  // fourJS identifies a geometry by its native `id`. Import keeps the authored
  // UUID as the map key, but the writer mints `geometry-1`, `geometry-2`, … so a
  // saved document never collides with a caller's texture or image table.
  // Identity inside the document — two draws sharing one geometry — is what
  // survives, and that is what this test pins.
  const json = reference("shared geometry");
  expect(json.object.children[0].geometry).toBe(
    json.object.children[1].geometry,
  );
  const asset = parseThreeObject(json);
  try {
    const written = writeThreeObject(asset.root);
    expect(written.object.children[0].geometry).toBe(
      written.object.children[1].geometry,
    );
    expect(written.geometries).toHaveLength(1);
    expect(written.object.children[0].geometry).not.toBe(
      json.object.children[0].geometry,
    );
    const shared = readByThree(reference, "shared geometry export", written);
    expect(shared).toBe(true);
  } finally {
    asset.dispose();
  }
});

// ---------------------------------------------------------------------------
// Challenger additions. Tests marked as exposing a defect are expected to fail
// until the implementation catches up; they pin r187 behaviour, not fourJS's.
// ---------------------------------------------------------------------------

/** An r187 batch of one triangle that reserves 16 vertices and 24 indices. */
const reservedBatch = () => reference("reserved batch");

it("keeps r187's reserved spans when a geometry reserves more than it uses", () => {
  // r187's record separates a geometry's reserved span from its packed span so
  // a later setGeometryAt can grow into the reservation; nextVertexStart and
  // nextIndexStart advance by the reserved counts, not the used ones.
  const json = reservedBatch();
  expect(json.object.geometryInfo[0]).toMatchObject({
    vertexCount: 3,
    reservedVertexCount: 16,
    indexCount: 3,
    reservedIndexCount: 24,
  });
  expect(json.object.nextVertexStart).toBe(16);
  expect(json.object.nextIndexStart).toBe(24);
  const asset = parseThreeObject(json);
  try {
    const written = writeThreeObject(asset.root);
    expect(written.object.geometryInfo[0]).toMatchObject({
      vertexCount: 3,
      reservedVertexCount: 16,
      indexCount: 3,
      reservedIndexCount: 24,
    });
    expect(written.object.nextVertexStart).toBe(16);
    expect(written.object.nextIndexStart).toBe(24);
  } finally {
    asset.dispose();
  }
});

it("rebuilds packed spans after addGeometry or deleteGeometry on an imported batch", () => {
  // rememberThreeBatch stores the r187 layout for an untouched round trip.
  // Editing the live fourJS batch (there is no setGeometryAt; add/delete are
  // the native mutations) must not re-emit that snapshot.
  const json = reservedBatch();
  const added = parseThreeObject(json);
  try {
    const extra = new BufferGeometry({
      positions: new Float32Array([0, 0, 0, 2, 0, 0, 0, 2, 0]),
      indices: new Uint16Array([0, 1, 2]),
    });
    added.root.addGeometry(extra);
    extra.dispose();
    const written = writeThreeObject(added.root);
    expect(written.object.geometryInfo).toHaveLength(2);
    expect(written.object.geometryInfo[0].reservedVertexCount).toBe(3);
    expect(written.object.geometryInfo[1].vertexStart).toBe(3);
    expect(written.object.nextVertexStart).toBe(6);
    expect(written.object.nextIndexStart).toBe(6);
    expect(written.object.availableGeometryIds).toEqual([]);
  } finally {
    added.dispose();
  }
  const deleted = parseThreeObject(json);
  try {
    deleted.root.deleteInstance(0);
    deleted.root.deleteGeometry(0);
    const written = writeThreeObject(deleted.root);
    expect(written.object.geometryInfo).toEqual([]);
    expect(written.object.nextVertexStart).toBe(0);
    expect(written.object.nextIndexStart).toBe(0);
    expect(written.object.availableGeometryIds).toEqual([]);
  } finally {
    deleted.dispose();
  }
});

it("keeps the authored spans of the surviving geometries after a delete", () => {
  // r187 keeps a deleted geometry's spans in its record and leaves the
  // surviving geometries at their authored offsets; fourJS re-packs the live
  // shapes from zero and renumbers them instead.
  const { json, first } = reference("batch after a delete");
  expect(json.object.geometryInfo[1]).toMatchObject({
    vertexStart: 3,
    indexStart: 3,
    reservedVertexCount: 4,
    reservedIndexCount: 6,
  });
  expect(json.object.nextVertexStart).toBe(7);
  expect(json.object.nextIndexStart).toBe(9);
  expect(json.object.availableGeometryIds).toEqual([first]);
  const asset = parseThreeObject(json);
  try {
    const written = writeThreeObject(asset.root);
    expect(written.object.geometryInfo[1]).toMatchObject({
      vertexStart: 3,
      indexStart: 3,
      reservedVertexCount: 4,
      reservedIndexCount: 6,
    });
    expect(written.object.nextVertexStart).toBe(7);
    expect(written.object.nextIndexStart).toBe(9);
    expect(written.object.availableGeometryIds).toEqual([first]);
  } finally {
    asset.dispose();
  }
});

it("keeps r187's absent-index sentinels on an unindexed batch record", () => {
  // r187 initialises the index fields to -1 and only assigns them for indexed
  // geometry, so an unindexed record carries indexStart/indexCount/
  // reservedIndexCount = -1 through its own round trip.
  const json = reference("unindexed batch");
  expect(json.object.geometryInfo[0]).toMatchObject({
    indexStart: -1,
    indexCount: -1,
    reservedIndexCount: -1,
  });
  const asset = parseThreeObject(json);
  try {
    const written = writeThreeObject(asset.root);
    expect(written.object.geometryInfo[0]).toMatchObject({
      indexStart: -1,
      indexCount: -1,
      reservedIndexCount: -1,
    });
  } finally {
    asset.dispose();
  }
});

it("writes a colours texture for a native batch whose colours were authored all-white", () => {
  // r187 allocates the colour table on the first setColorAt even when every
  // authored colour is white — the same rule the InstancedMesh tests pin —
  // so an equivalent native fourJS batch must export one too.
  const colorsTexture = reference("all-white batch colours");
  expect(colorsTexture).toBeDefined();

  const geometry = new BufferGeometry({
    positions: new Float32Array([0, 0, 0, 4, 0, 0, 0, 4, 0]),
    indices: new Uint16Array([0, 1, 2]),
  });
  const batch = new BatchedMesh(new UnlitMaterial());
  try {
    const id = batch.addGeometry(geometry);
    const inst = batch.addInstance(id);
    batch.setColorAt(inst, [1, 1, 1, 1]);
    const written = writeThreeObject(batch);
    expect(written.object.colorsTexture).toBeDefined();
    const image = written.images.find(
      (i) => i.uuid === written.object.colorsTexture.image,
    );
    expect(image).toBeDefined();
    expect(image.url.data.every((channel) => channel === 1)).toBe(true);
  } finally {
    batch.dispose();
    geometry.dispose();
  }
});

it("leaves a frozen LOD's authored level visibility untouched on round trip", () => {
  // r187's own writer→reader→writer loop keeps every level child visible as
  // authored, and its getObjectForDistance keys the level's hysteresis on that
  // visibility. fourJS's writer marks all but its selection history's level
  // invisible, which kills the hysteresis on the reloaded r187 side.
  // `selected` is the level that r187 picks at 12.4 from its own record.
  const { json, selected } = reference("frozen levels");
  expect(json.object.children.map((child) => child.visible)).toEqual([
    true,
    true,
    true,
  ]);
  const asset = parseThreeObject(json);
  try {
    const written = writeThreeObject(asset.root);
    expect(written.object.children.map((child) => child.visible)).toEqual([
      true,
      true,
      true,
    ]);
    const after = readByThree(reference, "frozen levels export", written);
    expect(after).toBe(selected);
  } finally {
    asset.dispose();
  }
});

it("selects the same level as r187 when the record freezes a middle level", () => {
  // A record written after r187's own update(camera) carries the active level
  // in the level objects' visibility, and r187's getObjectForDistance applies
  // that level's hysteresis when it is visible. fourJS forces every imported
  // level visible and selects from scratch with no history, so at 12.4 —
  // inside the authored hysteresis band (12.5 − 12.5·0.125 = 10.9375) — the
  // two engines pick different levels from the same record.
  const distances = [12.4, 12.6, 39, 41];
  const { json, selected } = reference("frozen middle level");
  const asset = parseThreeObject(json);
  try {
    const camera = new PerspectiveCamera();
    for (const [i, distance] of distances.entries())
      expect(asset.root.selectForView(camera, distance, true).id).toBe(
        selected[i],
      );
  } finally {
    asset.dispose();
  }
});

it("rejects a batch instance that names a geometry outside the record", () => {
  const json = reference("one-instance batch");
  json.object.instanceInfo[0].geometryIndex = 9;
  expect(() => parseThreeObject(through(json))).toThrow(RangeError);
});

it("keeps the authored pivot and fixed matrix after two rotation edits", () => {
  // The pivot survives reimport (see the fixed-matrix test above); it must
  // also survive edits made while the matrix is frozen, which leave both the
  // pivot and the authored 16 matrix elements untouched on re-export.
  const json = fixedBone();
  const asset = parseThreeObject(json);
  try {
    const node = asset.root.children[0];
    node.transform.rotation.set(
      node.transform.rotation.x + 0.3,
      node.transform.rotation.y,
      node.transform.rotation.z,
      node.transform.rotation.w,
    );
    node.transform.rotation.set(
      node.transform.rotation.x,
      node.transform.rotation.y + 0.2,
      node.transform.rotation.z,
      node.transform.rotation.w,
    );
    const written = writeThreeObject(asset.root);
    expect(written.object.children[0].pivot).toEqual([1, 0, -1]);
    expect(written.object.children[0].matrixAutoUpdate).toBe(false);
    for (let i = 0; i < 16; i++)
      expect(written.object.children[0].matrix[i]).toBeCloseTo(
        fixedMatrix[i],
        12,
      );
  } finally {
    asset.dispose();
  }
});
