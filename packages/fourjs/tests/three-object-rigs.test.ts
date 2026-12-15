import * as THREE from "three";
import { expect, it } from "vitest";
import { Mesh, buildRenderList } from "@fourjs/render";
import {
  Bone,
  Group,
  resolveWorldTransform,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { UnlitMaterial, StandardMaterial } from "@fourjs/materials";
import { Matrix4, Vector3 } from "@fourjs/math";
import { parseThreeObject, writeThreeObject } from "../src/index.js";

function triangle() {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0.2, 0, 0.5, 0, 0, 0, 0.5, 0], 3),
  );
  g.setIndex([0, 1, 2]);
  return g;
}
function skinned() {
  const scene = new THREE.Scene(),
    g = triangle(),
    m = new THREE.MeshBasicMaterial();
  g.setAttribute(
    "skinIndex",
    new THREE.Uint16BufferAttribute([0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  g.setAttribute(
    "skinWeight",
    new THREE.Float32BufferAttribute(
      [0.25, 0.75, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
      4,
    ),
  );
  const root = new THREE.Bone(),
    tip = new THREE.Bone();
  root.name = "Root";
  tip.name = "Finger";
  tip.position.y = 0.5;
  root.add(tip);
  const a = new THREE.SkinnedMesh(g, m),
    b = new THREE.SkinnedMesh(g, m);
  a.position.x = 0.4;
  root.position.x = 0.2;
  b.position.set(-0.6, 0.1, 0.3);
  scene.add(a, b, root);
  scene.updateMatrixWorld(true);
  const shared = new THREE.Skeleton([root, tip]);
  a.bindMode = THREE.AttachedBindMode;
  a.bind(shared, a.matrixWorld);
  b.bindMode = THREE.DetachedBindMode;
  b.bind(shared, new THREE.Matrix4().makeTranslation(-0.5, 0.2, 0.1));
  const wire = scene.toJSON();
  return { root, tip, a, b, shared, g, scene, wire };
}
it("resolves later joint UUIDs and matches r187 bone transforms for shared attached and detached skin binds", () => {
  const p = skinned(),
    oracle = new THREE.ObjectLoader().parse(p.wire),
    asset = parseThreeObject(p.wire);
  const nativeA = asset.nodes.get(p.a.uuid) as Mesh,
    nativeB = asset.nodes.get(p.b.uuid) as Mesh;
  const tip = asset.nodes.get(p.tip.uuid) as Bone,
    rt = oracle.getObjectByProperty("uuid", p.tip.uuid)!;
  expect(tip).toBeInstanceOf(Bone);
  expect(nativeA.skeleton).toBe(asset.skeletons.get(p.shared.uuid));
  expect(nativeB.skeleton).toBe(nativeA.skeleton);
  const moved = [nativeA, nativeB];
  const reference = [p.a, p.b].map(
    (o) => oracle.getObjectByProperty("uuid", o.uuid) as THREE.SkinnedMesh,
  );
  const expectedSkeleton = reference[0].skeleton;
  expect(nativeA.skeleton!.bones.map((bone) => bone.id)).toEqual(
    expectedSkeleton.bones.map((bone) => bone.uuid),
  );
  expect(nativeA.skeleton!.inverseBindMatrices).toEqual(
    Float32Array.from(expectedSkeleton.boneInverses.flatMap((m) => m.elements)),
  );
  for (const t of [0, 0.5, 1]) {
    tip.rotation.setFromAxisAngle(new Vector3(0, 0, 1), t);
    rt.rotation.z = t;
    moved.forEach((n, i) => n.position.set(0.2 + i + t, 0.1, -0.3));
    reference.forEach((n, i) => n.position.set(0.2 + i + t, 0.1, -0.3));
    oracle.updateMatrixWorld(true);
    resolveWorldTransforms(asset.root);
    rt.matrixWorld.elements.forEach((v, i) =>
      expect(tip.transform.worldMatrix.elements[i]).toBeCloseTo(v, 5),
    );
    const items = buildRenderList(asset.root, []);
    expect(items.length).toBe(2);
    for (let i = 0; i < 2; i++)
      for (let v = 0; v < 3; v++) {
        const expected = reference[i]
          .getVertexPosition(v, new THREE.Vector3())
          .applyMatrix4(reference[i].matrixWorld);
        const actual = new Vector3()
          .fromArray(
            moved[i].updateCpuGeometry(undefined, undefined, true).positions,
            3 * v,
          )
          .applyMatrix4(resolveWorldTransform(moved[i]));
        [actual.x, actual.y, actual.z].forEach((x, j) =>
          expect(x).toBeCloseTo(expected.toArray()[j], 5),
        );
      }
  }
  asset.dispose();
  expect(nativeA.bindGeometry.disposed).toBe(true);
});
it("restores active instance count, exact transforms and linear material tints with shared geometry", () => {
  const scene = new THREE.Scene(),
    g = triangle(),
    m = new THREE.MeshStandardMaterial({ color: 0x809020 }),
    n = new THREE.MeshBasicMaterial({ color: 0xff8090 });
  g.addGroup(0, 3, 0);
  g.addGroup(0, 3, 1);
  const many = new THREE.InstancedMesh(g, [m, n], 4);
  many.name = "Painted";
  many.position.set(-1, 2, 3);
  many.layers.set(3);
  many.castShadow = true;
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < 4; i++)
    many.setMatrixAt(
      i,
      matrix.makeRotationZ(i * 0.25).setPosition(i, -i, i * 0.3),
    );
  many.setColorAt(0, new THREE.Color(1, 1, 1));
  many.setColorAt(1, new THREE.Color(0.25, 0.5, 1));
  many.setColorAt(2, new THREE.Color(0.25, 0.5, 1));
  many.count = 3;
  scene.add(many);
  scene.updateMatrixWorld(true);
  const wire = scene.toJSON(),
    oracle = new THREE.ObjectLoader().parse(wire);
  oracle.updateMatrixWorld(true);
  const expected = oracle.getObjectByProperty(
    "uuid",
    many.uuid,
  ) as THREE.InstancedMesh;
  const asset = parseThreeObject(wire),
    group = asset.nodes.get(many.uuid) as Group,
    meshes = group.children as readonly Mesh<
      readonly (StandardMaterial | UnlitMaterial)[]
    >[];
  expect(meshes).toHaveLength(3);
  expect(meshes[0].material[0]).toBe(asset.materials.get(m.uuid)?.material);
  expect(meshes[1].material[0]).toBe(meshes[2].material[0]);
  expect(meshes[0].geometry).toBe(meshes[2].geometry);
  const point = new THREE.Vector3(0.2, 0.1, -0.4);
  for (let i = 0; i < 3; i++) {
    expected.getMatrixAt(i, matrix);
    const want = point
      .clone()
      .applyMatrix4(matrix)
      .applyMatrix4(expected.matrixWorld);
    const a = new Vector3(point.x, point.y, point.z).applyMatrix4(
      resolveWorldTransform(meshes[i]),
    );
    expect(a.x).toBeCloseTo(want.x, 5);
    expect(a.y).toBeCloseTo(want.y, 5);
    expect(a.z).toBeCloseTo(want.z, 5);
    expect(meshes[i].layers).toBe(8);
    expect(meshes[i].castShadow).toBe(true);
    const c = new THREE.Color();
    expected.getColorAt(i, c);
    for (let k = 0; k < 2; k++) {
      const mat = meshes[i].material[k],
        rgb = mat instanceof StandardMaterial ? mat.baseColor : mat.color;
      const tint = c.clone().multiply([m, n][k].color);
      [tint.r, tint.g, tint.b].forEach((v, j) =>
        expect(rgb[j]).toBeCloseTo(v, 5),
      );
    }
  }
  expect(buildRenderList(asset.root, [])).toHaveLength(6);
  asset.dispose();
  expect(meshes[1].material[1].disposed).toBe(true);
});

it("rejects invalid skeleton dictionaries, missing mesh bindings and invalid palettes", () => {
  const p = skinned(),
    wire = p.wire as unknown as {
      skeletons: Record<string, unknown>[];
      object: { children: Record<string, unknown>[] };
    },
    sk = wire.skeletons[0];
  for (const edit of [
    { bones: [p.a.uuid, p.tip.uuid] },
    { bones: ["missing", p.tip.uuid] },
    { boneInverses: [] },
    { boneInverses: [[0], new THREE.Matrix4().toArray()] },
  ])
    expect(() =>
      parseThreeObject({ ...wire, skeletons: [{ ...sk, ...edit }] }),
    ).toThrow();
  expect(() => parseThreeObject({ ...wire, skeletons: [] })).toThrow(/Missing/);
  for (const d of [{ bindMode: "other" }, { bindMatrix: [0] }]) {
    const object = {
      ...wire.object,
      children: wire.object.children.map((n) =>
        n.uuid === p.a.uuid ? { ...n, ...d } : n,
      ),
    };
    expect(() => parseThreeObject({ ...wire, object })).toThrow();
  }
  const mesh = p.scene.getObjectByProperty(
    "uuid",
    p.a.uuid,
  )! as THREE.SkinnedMesh;
  mesh.geometry.getAttribute("skinIndex").setX(0, 9);
  expect(() => parseThreeObject(p.scene.toJSON())).toThrow(/joint/);
});

it("validates instance stream capacities and skips inactive matrix slots", () => {
  const g = triangle(),
    m = new THREE.MeshBasicMaterial(),
    instance = new THREE.InstancedMesh(g, m, 2),
    wire = instance.toJSON();
  for (const edit of [
    { count: -1 },
    { count: 3 },
    { instanceMatrix: { itemSize: 3, array: [] } },
    { instanceMatrix: { itemSize: 16, array: [0] } },
    { instanceColor: { itemSize: 4, array: [] } },
    { instanceColor: { itemSize: 3, array: [1] } },
    { instanceColor: { itemSize: 3, array: [] } },
  ])
    expect(() =>
      parseThreeObject({ ...wire, object: { ...wire.object, ...edit } }),
    ).toThrow(/instance/);
  expect(
    parseThreeObject({ ...wire, object: { ...wire.object, count: 0 } }).root
      .children,
  ).toHaveLength(0);
  instance.setColorAt(0, new THREE.Color(0.5, 1, 1));
  const asset = parseThreeObject(instance.toJSON());
  expect(asset.root.children).toHaveLength(2);
  asset.dispose();
});

it("writes shared attached and detached skin bindings that upstream r187 reposes identically", () => {
  const fixture = skinned(),
    asset = parseThreeObject(fixture.wire);
  const encoded = writeThreeObject(asset.root);
  const reference = new THREE.ObjectLoader().parse(
    JSON.parse(JSON.stringify(encoded)),
  );
  const [a, b, root] = reference.children as [
    THREE.SkinnedMesh,
    THREE.SkinnedMesh,
    THREE.Bone,
  ];
  expect(a.skeleton).toBe(b.skeleton);
  expect(b.skeleton.bones[1]).toBe(root.children[0]);
  expect(a.geometry).toBe(b.geometry);
  expect(a.material).toBe(b.material);
  expect(b.bindMode).toBe("detached");
  for (const angle of [0, 0.7]) {
    fixture.tip.rotation.z = angle;
    root.children[0].rotation.z = angle;
    fixture.scene.updateMatrixWorld(true);
    reference.updateMatrixWorld(true);
    for (const [index, source] of [fixture.a, fixture.b].entries()) {
      const actual = [a, b][index].getVertexPosition(0, new THREE.Vector3());
      const expected = source.getVertexPosition(0, new THREE.Vector3());
      expect(actual.distanceTo(expected)).toBeLessThan(1e-6);
    }
  }
  expect(() => writeThreeObject(asset.nodes.get(fixture.a.uuid)!)).toThrow(
    /outside/,
  );
  asset.dispose();
});

it("reassembles active instance matrices and linear tints with shared outer geometry and material", () => {
  const src = new THREE.Scene(),
    g = triangle(),
    m = new THREE.MeshBasicMaterial(),
    batch = new THREE.InstancedMesh(g, m, 2);
  batch.setMatrixAt(0, new THREE.Matrix4().makeTranslation(3, 2, 1));
  batch.setColorAt(1, new THREE.Color(0.25, 0.5, 1));
  const enclosing = new THREE.Group();
  enclosing.renderOrder = 4;
  src.add(enclosing.add(batch, new THREE.Mesh(g, m)));
  const asset = parseThreeObject(src.toJSON()),
    group = asset.nodes.get(batch.uuid)!;
  group.children[1].transform.setLocalMatrix(
    new Matrix4().makeTranslation(-3, 4, 5),
  );
  const wire = writeThreeObject(asset.root),
    out = new THREE.ObjectLoader().parse(JSON.parse(JSON.stringify(wire)));
  const [instances, other] = out.children[0].children as [
    THREE.InstancedMesh,
    THREE.Mesh,
  ];
  expect(instances.isInstancedMesh).toBe(true);
  expect(instances.count).toBe(2);
  expect(instances.geometry).toBe(other.geometry);
  expect(instances.material).toBe(other.material);
  const color = new THREE.Color(),
    matrix = new THREE.Matrix4();
  instances.getColorAt(1, color);
  instances.getMatrixAt(1, matrix);
  expect(color.toArray()).toEqual([0.25, 0.5, 1]);
  expect(matrix.elements.slice(12, 15)).toEqual([-3, 4, 5]);
  group.children[0].visible = false;
  const restoredGroup = new THREE.ObjectLoader().parse(
    writeThreeObject(asset.root),
  ).children[0];
  const expanded = restoredGroup.children[0];
  // An expanded instance batch inherits its parent order in the original renderer.
  expect(restoredGroup.renderOrder).toBe(4);
  expect(expanded.type).toBe("Object3D");
  expect(expanded.children.map((child) => child.visible)).toEqual([
    false,
    true,
  ]);
  asset.dispose();
});
