import { WebXRController } from "three/src/renderers/webxr/WebXRController.js";
import * as three from "three";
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

function compare(a: ArrayLike<number>, b: ArrayLike<number>) {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) expect(a[i]).toBeCloseTo(b[i], 5);
}
const ray = () =>
  new SceneRaycaster().set(new Vector3(0.15, 0.25, 4), new Vector3(0, 0, -2));
const ref = () =>
  new three.Raycaster(
    new three.Vector3(0.15, 0.25, 4),
    new three.Vector3(0, 0, -1),
  );
it("returns every face with local barycentrics, UV channels, authored material side and the queried range", () => {
  const scene = new three.Scene(),
    g = new three.BufferGeometry().copy(new three.BoxGeometry(2, 2, 2));
  g.setAttribute("uv1", g.getAttribute("uv").clone());
  const materials = g.groups.map(
    () => new three.MeshBasicMaterial({ side: three.DoubleSide }),
  );
  const mesh = new three.Mesh(g, materials);
  mesh.scale.set(1.3, 0.8, 1.4);
  scene.add(mesh);
  scene.updateMatrixWorld(true);
  const imported = parseThreeObject(scene.toJSON()),
    nq = ray(),
    rq = ref();
  const native = nq.intersectObject(imported.root),
    oracle = rq.intersectObject(scene);
  expect(native).toHaveLength(2);
  native.forEach((h, i) => {
    const r = oracle[i];
    expect(h.distance).toBeCloseTo(r.distance, 5);
    compare(h.point.toArray(), r.point.toArray());
    expect(h.faceIndex).toBe(r.faceIndex);
    expect(h.face!.materialIndex).toBe(r.face!.materialIndex);
    compare(h.face!.normal.toArray(), r.face!.normal.toArray());
    compare(h.normal!.toArray(), r.normal!.toArray());
    compare(h.uv!.toArray(), r.uv!.toArray());
    compare(h.uv1!.toArray(), r.uv1!.toArray());
    compare(h.barycoord!.toArray(), r.barycoord!.toArray());
  });
  nq.near = 4;
  expect(nq.intersectObject(imported.root)).toHaveLength(1);
  nq.far = 5;
  expect(nq.intersectObject(imported.root)).toEqual([]);
  const node = imported.nodes.get(mesh.uuid)!;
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
  const scene = new three.Scene(),
    g = new three.PlaneGeometry(2, 2),
    m = new three.MeshBasicMaterial({ side: three.DoubleSide });
  const inst = new three.InstancedMesh(g, m, 3),
    batch = new three.BatchedMesh(4, 24, 36, m),
    id = batch.addGeometry(g);
  for (let i = 0; i < 3; i++) {
    const mat = new three.Matrix4().makeTranslation(0, 0, -i);
    inst.setMatrixAt(i, mat);
    const b = batch.addInstance(id);
    batch.setMatrixAt(b, mat);
    if (i === 1) batch.setVisibleAt(b, false);
  }
  inst.count = 2;
  scene.add(inst, batch);
  scene.updateMatrixWorld(true);
  const asset = parseThreeObject(scene.toJSON());
  for (const obj of [inst, batch]) {
    const expected = ref().intersectObject(obj),
      actual = ray().intersectObject(asset.nodes.get(obj.uuid)!, false);
    expect(actual).toHaveLength(expected.length);
    actual.forEach((h, i) => {
      expect(h.object).toBe(asset.nodes.get(obj.uuid));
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
  for (const eye of [
    new three.PerspectiveCamera(65, 1, 0.1, 20),
    new three.OrthographicCamera(-1, 1, 1, -1, 0.4, 20),
  ]) {
    const scene = new three.Scene(),
      sprite = new three.Sprite(new three.SpriteMaterial({ rotation: 0.65 }));
    eye.position.set(1, 1, 3);
    eye.lookAt(0, 0, 0);
    sprite.center.set(0.4, 0.6);
    sprite.scale.set(2, 1, 1);
    scene.add(sprite, eye);
    scene.updateMatrixWorld(true);
    const asset = parseThreeObject(scene.toJSON()),
      ndc = new three.Vector2(0.04, 0.03),
      rq = new three.Raycaster(),
      nq = new SceneRaycaster().setFromCamera(
        ndc,
        asset.nodes.get(eye.uuid) as Camera,
      );
    rq.setFromCamera(ndc, eye);
    compare(nq.ray.origin.toArray(), rq.ray.origin.toArray());
    compare(nq.ray.direction.toArray(), rq.ray.direction.toArray());
    const [r] = rq.intersectObject(sprite),
      hits = nq.intersectObject(asset.root);
    expect(hits).toHaveLength(1);
    expect(hits[0].distance).toBeCloseTo(r.distance, 5);
    compare(hits[0].uv!.toArray(), r.uv!.toArray());
    expect(hits[0].face).toBeUndefined();
    const active = asset.nodes.get(sprite.uuid) as CameraFacingSprite;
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
  const scene = new three.Scene();
  const g = new three.BufferGeometry().setFromPoints([
    new three.Vector3(0, 0, 0),
    new three.Vector3(1, 0, -1),
  ]);
  const p = new three.Points(g, new three.PointsMaterial()),
    l = new three.LineSegments(g, new three.LineBasicMaterial());
  scene.add(p, l);
  scene.updateMatrixWorld(true);
  const asset = parseThreeObject(scene.toJSON());
  const expected = ref().intersectObject(scene),
    actual = ray().intersectObject(asset.root);
  expect(actual).toHaveLength(expected.length);
  actual.forEach((h, i) => {
    const r = expected[i];
    expect(h.index).toBe(r.index);
    expect(h.distance).toBeCloseTo(r.distance, 5);
    compare(h.point.toArray(), r.point.toArray());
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
  for (const C of [three.Line, three.LineLoop]) {
    const scene = new three.Scene(),
      g = new three.BufferGeometry().setFromPoints([
        new three.Vector3(0.1, 0, 0),
        new three.Vector3(0.2, 0.3, 0),
        new three.Vector3(0.1, 0.4, 0),
      ]);
    g.setIndex([0, 1, 2]);
    scene.add(new C(g, new three.LineBasicMaterial()));
    const asset = parseThreeObject(scene.toJSON());
    expect(
      ray()
        .intersectObject(asset.root)
        .map((h) => h.index),
    ).toEqual(
      ref()
        .intersectObject(scene)
        .map((h) => h.index),
    );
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
  const r = new WebXRController().getTargetRaySpace();
  r.matrixAutoUpdate = true;
  r.position.set(1, 0, 2);
  r.rotation.y = 0.5;
  r.updateMatrixWorld(true);
  const q = new SceneRaycaster().setFromNode(group),
    rq = new three.Raycaster().setFromXRController(r);
  compare(q.ray.origin.toArray(), rq.ray.origin.toArray());
  compare(q.ray.direction.toArray(), rq.ray.direction.toArray());
  const scene = new three.Scene(),
    lod = new three.LOD(),
    g = new three.PlaneGeometry(2, 2),
    m = new three.MeshBasicMaterial(),
    a = new three.Mesh(g, m),
    b = new three.Mesh(g, m);
  lod.addLevel(a, 0);
  lod.addLevel(b, 3);
  scene.add(lod);
  scene.updateMatrixWorld(true);
  const asset = parseThreeObject(scene.toJSON());
  for (const z of [1, 4]) {
    const query = ray();
    query.ray.origin.z = z;
    const [h] = query.intersectObject(asset.root);
    expect(h.object).toBe(asset.nodes.get((z < 3 ? a : b).uuid));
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
