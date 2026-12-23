import { expect, it } from "vitest";
import { Mesh, CameraFacingSprite, Sprite } from "@fourjs/render";
import {
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  ObliqueCamera,
  Bone,
  Skeleton,
  MorphWeights,
  type Camera,
} from "@fourjs/scene";
import { Matrix3, Vector3 } from "@fourjs/math";
import { BufferGeometry, boxGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { parseThreeObject, SceneRaycaster } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function compare(a: ArrayLike<number>, b: ArrayLike<number>) {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) expect(a[i]).toBeCloseTo(b[i], 5);
}
// The recorded r187 hits use this ray.
const ray = () =>
  new SceneRaycaster().set(new Vector3(0.15, 0.25, 4), new Vector3(0, 0, -2));
it("returns every face with local barycentrics, UV channels, authored material side and the queried range", () => {
  const { scene, mesh, hits } = reference("box");
  const imported = parseThreeObject(scene),
    nq = ray();
  const native = nq.intersectObject(imported.root);
  expect(native).toHaveLength(2);
  native.forEach((h, i) => {
    const r = hits[i];
    expect(h.distance).toBeCloseTo(r.distance, 5);
    compare(h.point.toArray(), r.point);
    expect(h.faceIndex).toBe(r.faceIndex);
    expect(h.face!.materialIndex).toBe(r.face.materialIndex);
    compare(h.face!.normal.toArray(), r.face.normal);
    compare(h.normal!.toArray(), r.normal);
    compare(h.uv!.toArray(), r.uv);
    compare(h.uv1!.toArray(), r.uv1);
    compare(h.barycoord!.toArray(), r.barycoord);
  });
  nq.near = 4;
  expect(nq.intersectObject(imported.root)).toHaveLength(1);
  nq.far = 5;
  expect(nq.intersectObject(imported.root)).toEqual([]);
  const node = imported.nodes.get(mesh)!;
  node.layers = 2;
  nq.near = 0;
  nq.far = Infinity;
  expect(nq.intersectObject(imported.root)).toEqual([]);
  nq.layers = 2;
  expect(nq.intersectObject(imported.root)).toHaveLength(2);
  expect(nq.intersectObject(imported.root, false)).toEqual([]);
  imported.dispose();
});
it("matches instanced transforms, active IDs, and sparse visible batched instance IDs", () => {
  const { scene, objects } = reference("instances and batches");
  const asset = parseThreeObject(scene);
  for (const { id, hits: expected } of objects) {
    const actual = ray().intersectObject(asset.nodes.get(id)!, false);
    expect(actual).toHaveLength(expected.length);
    actual.forEach((h, i) => {
      expect(h.object).toBe(asset.nodes.get(id));
      expect(h.instanceId).toBe(expected[i].instanceId);
      expect(h.batchId).toBe(expected[i].batchId);
      expect(h.distance).toBeCloseTo(expected[i].distance, 5);
    });
  }
  asset.dispose();
});
it("picks posed GPU vertices and updates bounds after the bind triangle moves away", () => {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    weights = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  const m = new Mesh(
      new BufferGeometry({
        positions,
        positions1: Float32Array.from(
          positions,
          (v, i) => v + (i % 3 === 0 ? 1 : 0),
        ),
        joints: new Uint16Array(12),
        weights,
      }),
      new UnlitMaterial(),
    ),
    joint = new Bone();
  m.skeleton = new Skeleton([joint]);
  m.addComponent(new MorphWeights(1));
  const q = ray();
  expect(q.intersectObject(m)).toHaveLength(1);
  joint.position.set(2, 0, 0);
  m.morphTargetWeights![0] = 1;
  expect(q.intersectObject(m)).toHaveLength(0);
  q.ray.origin.x += 3;
  const [h] = q.intersectObject(m);
  expect(h.point.x).toBeCloseTo(3.15);
  m.dispose();
});
it("matches camera ray origins, billboard rotation and world distance for both projection types", () => {
  for (const name of ["perspective", "orthographic"]) {
    const r187 = reference(`${name} sprite`);
    const asset = parseThreeObject(r187.scene),
      nq = new SceneRaycaster().setFromCamera(
        { x: 0.04, y: 0.03 },
        asset.nodes.get(r187.eye) as Camera,
      );
    compare(nq.ray.origin.toArray(), r187.origin);
    compare(nq.ray.direction.toArray(), r187.direction);
    const hits = nq.intersectObject(asset.root);
    expect(hits).toHaveLength(1);
    expect(hits[0].distance).toBeCloseTo(r187.distance, 5);
    compare(hits[0].uv!.toArray(), r187.uv);
    expect(hits[0].face).toBeUndefined();
    const active = asset.nodes.get(r187.sprite) as CameraFacingSprite;
    expect(() => ray().intersectObject(active)).toThrow(/camera/);
    const atlasSprite = new Sprite(active.material, {
      uvMatrix: new Matrix3().makeTranslation(4, 3),
    });
    expect(atlasSprite.geometry.uvs![0]).toBe(4);
    expect(ray().intersectObject(atlasSprite)[0].uv!.toArray()).toEqual([
      0.65, 0.75,
    ]);
    atlasSprite.dispose();
    asset.dispose();
  }
});
it("preserves point and line indices, distances and world hit coordinates", () => {
  const { scene, hits: expected } = reference("points and lines");
  const asset = parseThreeObject(scene);
  const actual = ray().intersectObject(asset.root);
  expect(actual).toHaveLength(expected.length);
  actual.forEach((h, i) => {
    const r = expected[i];
    expect(h.index).toBe(r.index);
    expect(h.distance).toBeCloseTo(r.distance, 5);
    compare(h.point.toArray(), r.point);
    if (r.distanceToRay !== undefined)
      expect(h.distanceToRay).toBeCloseTo(r.distanceToRay, 5);
  });
  const q = ray();
  q.near = -1;
  expect(() => q.intersectObjects([])).toThrow(RangeError);
  q.near = 0;
  q.ray.direction.set(0, 0, 0);
  expect(q.intersectObject(new Group())).toEqual([]);
  asset.dispose();
});

it("retains source indices for imported strips and loops and supports a custom node raycast", () => {
  for (const name of ["Line", "LineLoop"]) {
    const { scene, indices } = reference(name);
    const asset = parseThreeObject(scene);
    expect(
      ray()
        .intersectObject(asset.root)
        .map((h) => h.index),
    ).toEqual(indices);
    asset.dispose();
  }
  const parent = new Group(),
    child = new Group();
  parent.add(child);
  Object.assign(parent, { raycast: () => false });
  Object.assign(child, {
    raycast: (
      _q: SceneRaycaster,
      out: import("../src/index.js").SceneRayHit[],
    ) => out.push({ object: child, distance: 4, point: new Vector3() }),
  });
  expect(ray().intersectObject(parent)).toEqual([]);
  parent.layers = 2;
  expect(ray().intersectObject(parent)).toHaveLength(1);
});

it("matches XR target-ray world poses and near/far LOD selection", () => {
  const group = new Group();
  group.position.set(1, 0, 2);
  group.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.5);
  const q = new SceneRaycaster().setFromNode(group),
    r187 = reference("controller ray");
  compare(q.ray.origin.toArray(), r187.origin);
  compare(q.ray.direction.toArray(), r187.direction);
  const levels = reference("levels");
  const asset = parseThreeObject(levels.scene);
  for (const z of [1, 4]) {
    const query = ray();
    query.ray.origin.z = z;
    const [h] = query.intersectObject(asset.root);
    expect(h.object).toBe(asset.nodes.get(z < 3 ? levels.near : levels.far));
  }
  asset.dispose();
});

for (const range of [
  "negative-one-to-one",
  "zero-to-one",
  "reversed-zero-to-one",
] as const) {
  it("orders forward hits using the camera projection " + range, () => {
    const near = new Mesh(boxGeometry(), new UnlitMaterial()),
      far = new Mesh(near.geometry, near.material);
    near.position.set(0, 0, -3);
    far.position.set(0, 0, -6);
    for (const camera of [
      new OrthographicCamera({ near: 1, far: 10 }),
      new PerspectiveCamera({ near: 1, far: 10 }),
      new PerspectiveCamera({ near: 1, far: Infinity }),
    ]) {
      camera.updateProjectionMatrix(range);
      const caster = new SceneRaycaster().setFromCamera({ x: 0, y: 0 }, camera);
      expect(caster.ray.direction.z).toBeCloseTo(-1);
      const hits = caster.intersectObjects([far, near]);
      expect(hits[0].object).toBe(near);
      expect(hits[0].distance).toBeCloseTo(2.5);
      expect(hits.at(-1)?.object).toBe(far);
      caster.far = 2.4;
      expect(caster.intersectObjects([near, far])).toEqual([]);
    }
  });
  it("starts oblique rays on the transformed camera plane " + range, () => {
    const camera = new ObliqueCamera({ near: 1, far: 10 });
    camera.updateProjectionMatrix(range);
    const caster = new SceneRaycaster().setFromCamera({ x: 0.5, y: 0 }, camera);
    compare(caster.ray.origin.toArray(), [0.5, 0, 0]);
    const parent = new Group();
    parent.position.set(3, 4, 5);
    parent.rotation.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    parent.add(camera);
    caster.setFromCamera({ x: 0.5, y: 0 }, camera);
    compare(caster.ray.origin.toArray(), [3, 4, 4.5]);
    const box = new Mesh(boxGeometry(), new UnlitMaterial());
    box.position.copy(caster.ray.at(4, new Vector3()));
    const hits = caster.intersectObject(box);
    expect(hits[0].distance).toBeCloseTo(4 - Math.sqrt(1.5) / 2);
    caster.near = 5;
    expect(caster.intersectObject(box)).toEqual([]);
  });
}
