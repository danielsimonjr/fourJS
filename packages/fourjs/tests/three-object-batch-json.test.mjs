import { expect, it } from "vitest";
import * as T from "three";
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

/** Wraps a bare r187 object record in the document `ObjectLoader` expects. */
const document = (object) => ({
  metadata: { version: 4.7, type: "Object" },
  object,
});

/** Round-trips a record through JSON exactly as a saved scene file would. */
function saved(object) {
  return JSON.parse(JSON.stringify(document(object)));
}

/** Applies the same JSON round trip fourJS applies before it hands a record to a loader. */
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

/** r187's per-instance matrix table, read back element by element. */
function referenceMatrices(mesh) {
  const out = [],
    m = new T.Matrix4();
  for (let i = 0; i < mesh.count; i++)
    out.push(mesh.getMatrixAt(i, m).elements.slice());
  return out;
}

/** A three-triangle indexed triangle and a quad, small enough to eyeball. */
function triangle() {
  const g = new T.BufferGeometry();
  g.setAttribute(
    "position",
    new T.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
  );
  g.setIndex([0, 1, 2]);
  return g;
}

function quad() {
  const g = new T.BufferGeometry();
  g.setAttribute(
    "position",
    new T.BufferAttribute(
      new Float32Array([0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0]),
      3,
    ),
  );
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

it("round-trips instance matrices, colours, geometry sharing and morph weights for InstancedMesh", () => {
  const geometry = triangle();
  geometry.morphAttributes.position = [
    new T.BufferAttribute(new Float32Array([0, 0, 0, 3, 0, 0, 0, 3, 0]), 3),
  ];
  const source = new T.InstancedMesh(
    geometry,
    new T.MeshBasicMaterial({ color: 0x204060 }),
    3,
  );
  source.name = "scatter";
  source.castShadow = true;
  source.receiveShadow = true;
  source.frustumCulled = false;
  source.renderOrder = 3;
  source.layers.set(2);
  const matrices = [
    new T.Matrix4().makeTranslation(2.5, -1.25, 7),
    new T.Matrix4().makeRotationFromEuler(new T.Euler(0.3, -0.4, 0.15)),
    new T.Matrix4().makeScale(0.5, 2, 1.75),
  ];
  matrices.forEach((matrix, i) => source.setMatrixAt(i, matrix));
  const colors = [
    [0.25, 0.5, 0.75],
    [0.125, 1, 0.375],
    [0.875, 0.0625, 0.5],
  ];
  colors.forEach((rgb, i) => source.setColorAt(i, new T.Color(...rgb)));
  source.morphTargetInfluences = [0.4375];
  source.morphTargetDictionary = { bulge: 0 };
  source.updateMatrix();

  const json = through(source.toJSON());
  // Pin the authored record so a reader that silently drops a field cannot
  // still agree with a writer that drops the same field.
  expect(json.object.count).toBe(3);
  expect(json.object.instanceMatrix.array).toHaveLength(48);
  expect(json.object.instanceColor.array).toHaveLength(9);
  expect(json.object.morphTargetInfluences).toEqual([0.4375]);
  expect(json.object.morphTargetDictionary).toEqual({ bulge: 0 });

  const reference = new T.ObjectLoader().parse(json);
  const asset = parseThreeObject(json);
  try {
    const before = referenceMatrices(reference);
    expect(before).toHaveLength(3);
    for (const [i, expected] of matrices.entries())
      expectInstanceMatrix(before[i], expected.elements);
    for (const [i, rgb] of colors.entries())
      expect(reference.getColorAt(i, new T.Color()).toArray()).toEqual(
        rgb.map((v) => Math.fround(v)),
      );

    // Native side: one host with one child draw per instance, all sharing the
    // single imported geometry object and one material.
    expect(asset.root).toBeInstanceOf(Group);
    expect(asset.root.children).toHaveLength(3);
    const shared = asset.geometries.get(geometry.uuid)?.geometry;
    expect(shared).toBeInstanceOf(BufferGeometry);
    for (const child of asset.root.children) {
      expect(child.bindGeometry ?? child.geometry).toBe(shared);
      expect(child.morphTargetWeights[0]).toBe(Math.fround(0.4375));
    }
    for (const [i, expected] of matrices.entries())
      expectInstanceMatrix(
        asset.root.children[i].transform.localMatrix.elements,
        expected.elements,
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

    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded).toBeInstanceOf(T.InstancedMesh);
    expect(reloaded.count).toBe(3);
    const after = referenceMatrices(reloaded);
    for (const [i, expected] of matrices.entries())
      expectInstanceMatrix(after[i], expected.elements);
    for (const [i, rgb] of colors.entries())
      expect(reloaded.getColorAt(i, new T.Color()).toArray()).toEqual(
        rgb.map((v) => Math.fround(v)),
      );
    expect(reloaded.morphTargetInfluences).toEqual([0.4375]);
    expect(reloaded.morphTargetDictionary).toEqual({ bulge: 0 });
    expect(reloaded.geometry.morphAttributes.position[0].array).toEqual(
      geometry.morphAttributes.position[0].array,
    );
    expect(written.geometries).toHaveLength(1);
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
  const geometry = triangle();
  const plain = new T.InstancedMesh(geometry, new T.MeshBasicMaterial(), 2);
  plain.setMatrixAt(0, new T.Matrix4().makeTranslation(1, 0, 0));
  plain.setMatrixAt(1, new T.Matrix4().makeTranslation(0, 1, 0));

  const white = new T.InstancedMesh(geometry, new T.MeshBasicMaterial(), 2);
  white.setMatrixAt(0, new T.Matrix4().makeTranslation(1, 0, 0));
  white.setMatrixAt(1, new T.Matrix4().makeTranslation(0, 1, 0));
  // r187 allocates the table on the first setColorAt, so all-white is still authored data.
  white.setColorAt(0, new T.Color(1, 1, 1));
  white.setColorAt(1, new T.Color(1, 1, 1));

  for (const [mesh, expected] of [
    [plain, false],
    [white, true],
  ]) {
    const json = through(mesh.toJSON());
    const asset = parseThreeObject(json);
    try {
      const written = writeThreeObject(asset.root);
      expect(written.object.instanceColor !== undefined).toBe(expected);
      const reloaded = new T.ObjectLoader().parse(through(written));
      expect(reloaded.instanceColor !== null).toBe(expected);
      if (expected)
        for (const i of [0, 1])
          expect(reloaded.getColorAt(i, new T.Color()).toArray()).toEqual([
            1, 1, 1,
          ]);
    } finally {
      asset.dispose();
    }
  }
});

it("rejects an instance count or matrix table that disagrees with itself", () => {
  const json = through(
    new T.InstancedMesh(triangle(), new T.MeshBasicMaterial(), 2).toJSON(),
  );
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

/** A batch whose reserved spans, sparse instance IDs and RGBA colours all carry authored data. */
function authoredBatch() {
  const batch = new T.BatchedMesh(
    5,
    64,
    96,
    new T.MeshBasicMaterial({ color: 0x336699 }),
  );
  batch.name = "packed";
  const first = batch.addGeometry(triangle());
  const second = batch.addGeometry(quad());
  const a = batch.addInstance(first);
  const removed = batch.addInstance(first);
  const b = batch.addInstance(second);
  batch.deleteInstance(removed);
  batch.setMatrixAt(a, new T.Matrix4().makeTranslation(3.5, -2, 11));
  batch.setMatrixAt(b, new T.Matrix4().makeRotationY(0.625));
  batch.setVisibleAt(b, false);
  batch.setColorAt(a, new T.Color(0.2, 0.4, 0.6));
  batch.setColorAt(b, new T.Color(0.9, 0.35, 0.05));
  batch.perObjectFrustumCulled = false;
  batch.sortObjects = false;
  return { batch, first, second, a, b, removed };
}

it("round-trips batch capacity, per-instance geometry, transforms, visibility and colours", () => {
  const { batch, first, second, a, b, removed } = authoredBatch();
  const json = through(batch.toJSON());
  const reference = new T.ObjectLoader().parse(json);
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
      new T.Matrix4().makeTranslation(3.5, -2, 11).elements,
    );
    expect(reference.getGeometryIdAt(a)).toBe(first);
    expect(reference.getGeometryIdAt(b)).toBe(second);
    expect(reference.getVisibleAt(b)).toBe(false);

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

    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded).toBeInstanceOf(T.BatchedMesh);
    expect(reloaded.maxInstanceCount).toBe(5);
    // r187 exposes only `maxInstanceCount`; the vertex and index capacities
    // live in its private `_maxVertexCount`/`_maxIndexCount` fields.
    expect(reloaded._maxVertexCount).toBe(64);
    expect(reloaded._maxIndexCount).toBe(96);
    expect(reloaded.instanceCount).toBe(2);
    expect(reloaded._geometryCount).toBe(2);
    expect(reloaded.perObjectFrustumCulled).toBe(false);
    expect(reloaded.sortObjects).toBe(false);
    expect(reloaded.getGeometryIdAt(a)).toBe(first);
    expect(reloaded.getGeometryIdAt(b)).toBe(second);
    expect(reloaded.getVisibleAt(b)).toBe(false);
    expect(reloaded.getColorAt(a, new T.Color()).toArray()).toEqual(
      [0.2, 0.4, 0.6].map((v) => Math.fround(v)),
    );
    const matrix = new T.Matrix4();
    expectInstanceMatrix(
      reloaded.getMatrixAt(a, matrix).elements,
      new T.Matrix4().makeTranslation(3.5, -2, 11).elements,
    );
    expectInstanceMatrix(
      reloaded.getMatrixAt(b, matrix).elements,
      new T.Matrix4().makeRotationY(0.625).elements,
    );
    expect(reloaded.getGeometryRangeAt(first)).toMatchObject({
      vertexStart: 0,
      vertexCount: 3,
      indexStart: 0,
      indexCount: 3,
      start: 0,
      count: 3,
    });
    expect(reloaded.getGeometryRangeAt(second)).toMatchObject({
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
  const { batch, a, b } = authoredBatch();
  const json = through(batch.toJSON());
  const asset = parseThreeObject(json);
  try {
    const written = writeThreeObject(asset.root);
    const geometry = written.geometries[0];
    expect(geometry.data.attributes.position.array).toHaveLength(7 * 3);
    expect(geometry.data.index.array).toEqual([0, 1, 2, 3, 4, 5, 3, 5, 6]);
    // A reloaded r187 batch reads its indices back through the packed record.
    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.geometry.getAttribute("position").count).toBe(7);
    expect(reloaded.geometry.getIndex().count).toBe(9);
    const matrix = new T.Matrix4();
    reloaded.getMatrixAt(a, matrix);
    expect(matrix.elements.slice(12, 15)).toEqual([3.5, -2, 11]);
    reloaded.getMatrixAt(b, matrix);
    expect(matrix.elements.slice(0, 3)[0]).toBeCloseTo(Math.cos(0.625), 6);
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

    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded).toBeInstanceOf(T.BatchedMesh);
    expect(reloaded.instanceCount).toBe(2);
    expect(reloaded.getGeometryRangeAt(0).count).toBe(3);
    expect(reloaded.getGeometryRangeAt(1).count).toBe(6);
    expect(reloaded.getVisibleAt(b)).toBe(false);
    expect(reloaded.getColorAt(a, new T.Vector4()).toArray()).toEqual([
      0.5, 0.25, 0.125, 1,
    ]);
    const matrix = new T.Matrix4();
    expectInstanceMatrix(
      reloaded.getMatrixAt(a, matrix).elements,
      new Matrix4().makeTranslation(1, 2, 3).elements,
    );
    expectInstanceMatrix(
      reloaded.getMatrixAt(b, matrix).elements,
      new Matrix4().makeScale(2, 2, 2).elements,
    );
    // fourJS material colours cross 8-bit sRGB packing on export the same way
    // every other material record does; the green channel dominates.
    expect(reloaded.material.color.g).toBeGreaterThan(
      reloaded.material.color.r,
    );
    expect(reloaded.material.color.g).toBeGreaterThan(
      reloaded.material.color.b,
    );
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
  const source = new T.InstancedMesh(triangle(), new T.MeshBasicMaterial(), 1);
  source.morphTexture = new T.DataTexture(
    new Float32Array([1, 0.5]),
    2,
    1,
    T.RedFormat,
    T.FloatType,
  );
  const json = through(source.toJSON());
  expect(json.object.morphTexture).toBeUndefined();
  for (const key of Object.keys(json.object))
    expect(key).not.toMatch(/morphTexture/);

  const asset = parseThreeObject(json);
  try {
    expect(writeThreeObject(asset.root).object.morphTexture).toBeUndefined();
  } finally {
    source.morphTexture.dispose();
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
  const root = new T.LOD();
  root.name = "proxy";
  const levels = [
    [
      new T.Mesh(triangle(), new T.MeshBasicMaterial({ color: 0xff0000 })),
      0,
      0.5,
    ],
    [
      new T.Mesh(quad(), new T.MeshBasicMaterial({ color: 0x00ff00 })),
      12.5,
      0.125,
    ],
    [new T.Group(), 40, 0],
  ];
  levels.forEach(([object, distance, hysteresis]) => {
    object.name = "level-" + distance;
    root.addLevel(object, distance, hysteresis);
  });
  root.autoUpdate = false;
  root.position.set(1, 2, 3);
  // r187's `toJSON` copies `matrix` without recomputing it, so an authored
  // position only reaches the record once the caller updates it — the same
  // contract r187's own renderer follows.
  root.updateMatrix();

  const json = through(root.toJSON());
  expect(json.object.type).toBe("LOD");
  expect(json.object.autoUpdate).toBe(false);
  expect(json.object.levels).toEqual(
    levels.map(([object, distance, hysteresis]) => ({
      object: object.uuid,
      distance,
      hysteresis,
    })),
  );

  const reference = new T.ObjectLoader().parse(json);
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
    ).toEqual(
      levels.map(([object, distance, hysteresis]) => [
        object.uuid,
        distance,
        hysteresis,
      ]),
    );
    expect(asset.root.levels.map((level) => level.node.name)).toEqual([
      "level-0",
      "level-12.5",
      "level-40",
    ]);
    expect(
      reference.levels.map((level) => [
        level.object.uuid,
        level.distance,
        level.hysteresis,
      ]),
    ).toEqual(
      levels.map(([object, distance, hysteresis]) => [
        object.uuid,
        distance,
        hysteresis,
      ]),
    );

    const written = writeThreeObject(asset.root);
    expect(written.object.type).toBe("LOD");
    expect(written.object.autoUpdate).toBe(false);
    expect(written.object.levels).toEqual(
      levels.map(([object, distance, hysteresis]) => ({
        object: object.uuid,
        distance,
        hysteresis,
      })),
    );
    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.isLOD).toBe(true);
    expect(reloaded.autoUpdate).toBe(false);
    expect(
      reloaded.levels.map((level) => [
        level.object.uuid,
        level.distance,
        level.hysteresis,
      ]),
    ).toEqual(
      levels.map(([object, distance, hysteresis]) => [
        object.uuid,
        distance,
        hysteresis,
      ]),
    );
    expect(reloaded.position.toArray()).toEqual([1, 2, 3]);

    // The shared selection maths: every authored distance picks the same level
    // on the reloaded r187 LOD as on the fourJS one.
    // `autoUpdate` is false on both sides, so the comparison forces a
    // selection instead of letting each engine keep its frozen level.
    const nativeCamera = new PerspectiveCamera();
    for (const distance of [0, 5, 12.4, 12.6, 39, 41]) {
      const selected = reloaded.getObjectForDistance(distance);
      const nativeSelected = asset.root.selectForView(
        nativeCamera,
        distance,
        true,
      );
      expect(selected.uuid).toBe(nativeSelected.id);
    }
  } finally {
    asset.dispose();
  }
});

it("matches r187 LOD.toJSON for autoUpdate true and false without rewriting child visibility", () => {
  const levels = [
    [new T.Mesh(triangle(), new T.MeshBasicMaterial()), 0, 0.5],
    [new T.Mesh(quad(), new T.MeshBasicMaterial()), 12.5, 0.125],
  ];
  for (const autoUpdate of [true, false]) {
    const root = new T.LOD();
    levels.forEach(([object, distance, hysteresis]) =>
      root.addLevel(object, distance, hysteresis),
    );
    root.autoUpdate = autoUpdate;
    root.updateMatrix();
    const json = through(root.toJSON());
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
      const reloaded = new T.ObjectLoader().parse(through(written));
      expect(reloaded.autoUpdate).toBe(autoUpdate);
      expect(reloaded.children.map((child) => child.visible)).toEqual([
        true,
        true,
      ]);
    } finally {
      asset.dispose();
    }
  }
});

it("keeps autoUpdate true and hysteresis zero when the r187 record is minimal", () => {
  const root = new T.LOD(),
    only = new T.Group();
  root.addLevel(only, 0);
  const json = through(root.toJSON());
  expect(json.object.autoUpdate).toBe(true);
  expect(json.object.levels).toEqual([
    { object: only.uuid, distance: 0, hysteresis: 0 },
  ]);
  const asset = parseThreeObject(json);
  try {
    expect(asset.root.autoUpdate).toBe(true);
    expect(asset.root.levels).toHaveLength(1);
    expect(asset.root.levels[0].hysteresis).toBe(0);
    const written = writeThreeObject(asset.root);
    expect(written.object.autoUpdate).toBe(true);
    expect(written.object.levels[0]).toEqual({
      object: only.uuid,
      distance: 0,
      hysteresis: 0,
    });
  } finally {
    asset.dispose();
  }
});

it("rejects an LOD level that names a node outside the grouped children", () => {
  const json = saved(new T.LOD().toJSON().object);
  json.object.levels = [{ object: "not-a-child", distance: 0, hysteresis: 0 }];
  expect(() => parseThreeObject(through(json))).toThrow(RangeError);
});

it("round-trips the Bone transform and parent/child hierarchy through both loaders", () => {
  const root = new T.Bone();
  root.name = "hip";
  root.position.set(1.5, -2.25, 0.5);
  root.quaternion.setFromEuler(new T.Euler(0.2, -0.3, 0.6));
  root.scale.set(1.5, 1.5, 1.5);
  const knee = new T.Bone();
  knee.name = "knee";
  knee.position.set(0, 3, 0);
  const ankle = new T.Bone();
  ankle.name = "ankle";
  ankle.position.set(0, 2.5, 0);
  ankle.rotation.z = -0.25;
  root.add(knee);
  knee.add(ankle);
  root.updateMatrixWorld(true);

  const json = through(root.toJSON());
  expect(json.object.type).toBe("Bone");
  expect(json.object.children[0].type).toBe("Bone");
  expect(json.object.children[0].children[0].type).toBe("Bone");

  const reference = new T.ObjectLoader().parse(json);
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
    expect(reference.isBone).toBe(true);
    expect(reference.children[0].isBone).toBe(true);
    expect(reference.children[0].children[0].isBone).toBe(true);

    // The transform: r187's local matrix against the native decomposed local
    // matrix, on every bone in the chain.
    root.updateMatrix();
    knee.updateMatrix();
    ankle.updateMatrix();
    for (const [node, r187] of [
      [asset.root, root],
      [nativeKnee, knee],
      [nativeAnkle, ankle],
    ]) {
      node.transform.updateLocalMatrix();
      for (let i = 0; i < 16; i++)
        expect(node.transform.localMatrix.elements[i]).toBeCloseTo(
          r187.matrix.elements[i],
          12,
        );
    }
    // World transforms agree too, so the hierarchy is wired the same way.
    for (const [node, r187] of [
      [asset.root, root],
      [nativeKnee, knee],
      [nativeAnkle, ankle],
    ]) {
      const expected = r187.getWorldPosition(new T.Vector3()).toArray();
      const actual = resolveWorldTransform(node).elements;
      for (let i = 0; i < 3; i++)
        expect(actual[12 + i]).toBeCloseTo(expected[i], 9);
    }

    const written = writeThreeObject(asset.root);
    expect(written.object.type).toBe("Bone");
    expect(written.object.name).toBe("hip");
    expect(written.object.children[0].type).toBe("Bone");
    expect(written.object.children[0].children[0].type).toBe("Bone");
    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.isBone).toBe(true);
    expect(reloaded.children[0].isBone).toBe(true);
    expect(reloaded.children[0].children[0].isBone).toBe(true);
    expect([
      reloaded.name,
      reloaded.children[0].name,
      reloaded.children[0].children[0].name,
    ]).toEqual(["hip", "knee", "ankle"]);
    const reloadedMatrices = [];
    reloaded.traverse((node) => {
      if (!node.isBone) return;
      reloadedMatrices.push(node.matrix.elements.slice());
    });
    const authored = [root, knee, ankle].map((bone) =>
      bone.matrix.elements.slice(),
    );
    expect(reloadedMatrices).toHaveLength(3);
    for (const [i, expected] of authored.entries()) {
      for (let k = 0; k < 16; k++)
        expect(reloadedMatrices[i][k]).toBeCloseTo(expected[k], 6);
    }
  } finally {
    asset.dispose();
  }
});

it("keeps a bone under a fixed matrix and inside a scene export", () => {
  const scene = new T.Scene(),
    frozen = new T.Bone();
  frozen.matrixAutoUpdate = false;
  frozen.matrix.makeTranslation(5, -6, 7);
  frozen.pivot = new T.Vector3(1, 0, -1);
  scene.add(frozen);
  const json = through(scene.toJSON());
  const asset = parseThreeObject(json);
  try {
    expect(asset.root.children[0]).toBeInstanceOf(Bone);
    expect(asset.root.children[0].transform.matrixAutoUpdate).toBe(false);
    const written = writeThreeObject(asset.root);
    expect(written.object.children[0].type).toBe("Bone");
    expect(written.object.children[0].matrixAutoUpdate).toBe(false);
    expect(written.object.children[0].pivot).toEqual([1, 0, -1]);
    const reloaded = new T.ObjectLoader().parse(through(written));
    for (let i = 0; i < 16; i++)
      expect(reloaded.children[0].matrix.elements[i]).toBeCloseTo(
        frozen.matrix.elements[i],
        6,
      );
  } finally {
    asset.dispose();
  }
});

it("documents that an InstancedMesh draw range is not in r187's Object JSON at all", () => {
  // `BufferGeometry.toJSON` writes attributes, index, groups, morphs and
  // bounding volumes — never `drawRange`, and `BufferGeometryLoader` has no
  // branch that reads one back. So a truncated draw range cannot survive either
  // direction, and fourJS must not invent a field r187 would drop.
  const geometry = triangle();
  geometry.setDrawRange(0, 3);
  const source = new T.InstancedMesh(geometry, new T.MeshBasicMaterial(), 1);
  const json = through(source.toJSON());
  expect(json.object.drawRange).toBeUndefined();
  expect(json.geometries[0].data.drawRange).toBeUndefined();
  expect(JSON.stringify(json)).not.toContain("drawRange");
  const reloaded = new T.ObjectLoader().parse(json);
  expect(reloaded.geometry.drawRange.count).toBe(Infinity);
  expect(reloaded.geometry.drawRange.start).toBe(0);

  const asset = parseThreeObject(json);
  try {
    expect(asset.geometries.get(geometry.uuid).geometry.drawRange.count).toBe(
      Infinity,
    );
    const written = writeThreeObject(asset.root);
    expect(written.object.drawRange).toBeUndefined();
    expect(JSON.stringify(written)).not.toContain("drawRange");
    // r187 reads back the full primitive set, matching what it wrote.
    expect(
      new T.ObjectLoader().parse(through(written)).geometry.drawRange.count,
    ).toBe(Infinity);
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
  const geometry = triangle();
  const a = new T.Mesh(geometry, new T.MeshBasicMaterial());
  const b = new T.Mesh(geometry, a.material);
  const root = new T.Group();
  root.add(a);
  root.add(b);
  const json = through(root.toJSON());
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
    const reloaded = new T.ObjectLoader().parse(through(written));
    expect(reloaded.children[0].geometry).toBe(reloaded.children[1].geometry);
  } finally {
    asset.dispose();
  }
});

// ---------------------------------------------------------------------------
// Challenger additions. Tests marked as exposing a defect are expected to fail
// until the implementation catches up; they pin r187 behaviour, not fourJS's.
// ---------------------------------------------------------------------------

it("keeps r187's reserved spans when a geometry reserves more than it uses", () => {
  // r187's record separates a geometry's reserved span from its packed span so
  // a later setGeometryAt can grow into the reservation; nextVertexStart and
  // nextIndexStart advance by the reserved counts, not the used ones.
  const batch = new T.BatchedMesh(4, 64, 96, new T.MeshBasicMaterial());
  batch.addGeometry(triangle(), 16, 24);
  batch.addInstance(0);
  const json = through(batch.toJSON());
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
  const source = new T.BatchedMesh(4, 64, 96, new T.MeshBasicMaterial());
  source.addGeometry(triangle(), 16, 24);
  source.addInstance(0);
  const json = through(source.toJSON());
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
  const batch = new T.BatchedMesh(4, 64, 96, new T.MeshBasicMaterial());
  const first = batch.addGeometry(triangle());
  const second = batch.addGeometry(quad());
  const a = batch.addInstance(first);
  batch.addInstance(second);
  batch.deleteInstance(a);
  batch.deleteGeometry(first);
  const json = through(batch.toJSON());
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
  const loose = new T.BufferGeometry();
  loose.setAttribute(
    "position",
    new T.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
  );
  const batch = new T.BatchedMesh(2, 8, 16, new T.MeshBasicMaterial());
  batch.addGeometry(loose);
  batch.addInstance(0);
  const json = through(batch.toJSON());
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
  const reference = new T.BatchedMesh(2, 8, 4, new T.MeshBasicMaterial());
  reference.addGeometry(triangle());
  reference.addInstance(0);
  reference.setColorAt(0, new T.Color(1, 1, 1));
  expect(through(reference.toJSON()).object.colorsTexture).toBeDefined();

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
  const root = new T.LOD();
  const levels = [
    [new T.Mesh(triangle(), new T.MeshBasicMaterial()), 0, 0.5],
    [new T.Mesh(quad(), new T.MeshBasicMaterial()), 12.5, 0.125],
    [new T.Group(), 40, 0],
  ];
  levels.forEach(([object, distance, hysteresis]) =>
    root.addLevel(object, distance, hysteresis),
  );
  root.autoUpdate = false;
  root.updateMatrix();
  const json = through(root.toJSON());
  expect(json.object.children.map((child) => child.visible)).toEqual([
    true,
    true,
    true,
  ]);
  const before = new T.ObjectLoader().parse(json).getObjectForDistance(12.4);
  expect(before.uuid).toBe(levels[1][0].uuid);
  const asset = parseThreeObject(json);
  try {
    const written = writeThreeObject(asset.root);
    expect(written.object.children.map((child) => child.visible)).toEqual([
      true,
      true,
      true,
    ]);
    const after = new T.ObjectLoader()
      .parse(through(written))
      .getObjectForDistance(12.4);
    expect(after.uuid).toBe(before.uuid);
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
  const root = new T.LOD();
  const levels = [
    [new T.Mesh(triangle(), new T.MeshBasicMaterial()), 0, 0.5],
    [new T.Mesh(quad(), new T.MeshBasicMaterial()), 12.5, 0.125],
    [new T.Group(), 40, 0],
  ];
  levels.forEach(([object, distance, hysteresis]) =>
    root.addLevel(object, distance, hysteresis),
  );
  root.updateMatrix();
  // The state r187's update() leaves behind for a camera at distance 20.
  root.levels[0].object.visible = false;
  root.levels[1].object.visible = true;
  root.levels[2].object.visible = false;
  root.updateMatrixWorld(true);
  const json = through(root.toJSON());
  const reference = new T.ObjectLoader().parse(json);
  const asset = parseThreeObject(json);
  try {
    const camera = new PerspectiveCamera();
    for (const distance of [12.4, 12.6, 39, 41])
      expect(asset.root.selectForView(camera, distance, true).id).toBe(
        reference.getObjectForDistance(distance).uuid,
      );
  } finally {
    asset.dispose();
  }
});

it("rejects a batch instance that names a geometry outside the record", () => {
  const batch = new T.BatchedMesh(2, 8, 4, new T.MeshBasicMaterial());
  batch.addGeometry(triangle());
  batch.addInstance(0);
  const json = through(batch.toJSON());
  json.object.instanceInfo[0].geometryIndex = 9;
  expect(() => parseThreeObject(through(json))).toThrow(RangeError);
});

it("keeps the authored pivot and fixed matrix after two rotation edits", () => {
  // The pivot survives reimport (see the fixed-matrix test above); it must
  // also survive edits made while the matrix is frozen, which leave both the
  // pivot and the authored 16 matrix elements untouched on re-export.
  const scene = new T.Scene(),
    frozen = new T.Bone();
  frozen.matrixAutoUpdate = false;
  frozen.matrix.makeTranslation(5, -6, 7);
  frozen.pivot = new T.Vector3(1, 0, -1);
  scene.add(frozen);
  const json = through(scene.toJSON());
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
        frozen.matrix.elements[i],
        12,
      );
  } finally {
    asset.dispose();
  }
});
