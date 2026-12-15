import { it, expect } from "vitest";
import * as T from "three";
import { MorphWeights } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import {
  parseThreeObject,
  SceneRaycaster,
  cloneSceneNode,
} from "../src/index.js";

function compare(actual, expected) {
  expect(actual.length).toBeGreaterThan(0);
  expect(actual).toHaveLength(expected.length);
  actual.forEach((hit, i) => {
    const ref = expected[i];
    expect(hit.distance).toBeCloseTo(ref.distance, 5);
    hit.point
      .toArray()
      .forEach((v, j) => expect(v).toBeCloseTo(ref.point.toArray()[j], 5));
    expect(hit.instanceId).toBe(ref.instanceId);
    expect(hit.batchId).toBe(ref.batchId);
    expect(hit.index).toBe(ref.index);
  });
}

it("picks copied billboard, point, line and mesh nodes individually and in global distance order", () => {
  const scene = new T.Scene(),
    eye = new T.PerspectiveCamera(60, 1, 0.1, 10);
  eye.position.z = 4;
  const shape = new T.BufferGeometry().setFromPoints([
    new T.Vector3(0, 0, 0),
    new T.Vector3(2, 0, 0),
  ]);
  const plane = new T.Mesh(new T.PlaneGeometry(2, 2));
  const strip = new T.Line(shape);
  const cloud = new T.Points(shape);
  const billboard = new T.Sprite(new T.SpriteMaterial({ rotation: 0.3 }));
  billboard.center.set(0.4, 0.65);
  const sources = [plane, strip, cloud, billboard];
  sources.forEach((n, i) => (n.position.z = 0.5 * i));
  scene.add(eye, ...sources);
  scene.updateMatrixWorld(true);
  const asset = parseThreeObject(scene.toJSON());
  const originals = sources.map((n) => asset.nodes.get(n.uuid));
  const clones = originals.map((n) => cloneSceneNode(n));
  const mesh = new T.Mesh(),
    line = new T.Line(),
    points = new T.Points(),
    sprite = new T.Sprite();
  mesh.copy(plane);
  line.copy(strip);
  points.copy(cloud);
  sprite.copy(billboard);
  const copies = [mesh, line, points, sprite];
  try {
    copies.forEach((n, i) => {
      n.updateMatrixWorld(true);
      expect(clones[i].position.toArray()).toEqual(n.position.toArray());
      expect(clones[i].material === originals[i].material).toBe(
        n.material === sources[i].material,
      );
    });
    expect(clones[2].source).toBe(originals[2].source);
    expect(clones[2].geometry).not.toBe(originals[2].geometry);
    expect(clones[3].geometry).not.toBe(originals[3].geometry);
    originals[3].setAnchor(0.1, 0.1);
    billboard.center.set(0.1, 0.1);
    expect(clones[3].anchor.toArray()).toEqual(sprite.center.toArray());
    const rq = new T.Raycaster(),
      ndc = new T.Vector2(0.02, 0.01);
    rq.setFromCamera(ndc, eye);
    const nq = new SceneRaycaster().setFromCamera(
      ndc,
      asset.nodes.get(eye.uuid),
    );
    const expected = [[], [], [], []];
    mesh.raycast(rq, expected[0]);
    line.raycast(rq, expected[1]);
    points.raycast(rq, expected[2]);
    sprite.raycast(rq, expected[3]);
    clones.forEach((n, i) => compare(nq.intersectObject(n), expected[i]));
    compare(
      nq.intersectObjects(clones, false),
      rq.intersectObjects(copies, false),
    );
  } finally {
    clones[2].dispose();
    clones[3].dispose();
    asset.dispose();
  }
});

it("rebuilds named morph weights for each primitive and evaluates the mixed vertex", () => {
  const scene = new T.Scene();
  const geometry = new T.BufferGeometry().setFromPoints([
    new T.Vector3(0, 0, 0),
    new T.Vector3(1, 0, 0),
    new T.Vector3(0, 1, 0),
  ]);
  const mesh = new T.Mesh(geometry),
    line = new T.Line(geometry),
    cloud = new T.Points(geometry);
  const target = new T.Float32BufferAttribute([0, 0, 1, 1, 0, 2, 0, 1, 3], 3);
  target.name = "raised";
  geometry.morphAttributes.position = [target];
  mesh.updateMorphTargets();
  line.updateMorphTargets();
  cloud.updateMorphTargets();
  scene.add(mesh, line, cloud);
  const asset = parseThreeObject(scene.toJSON());
  try {
    for (const n of [mesh, line, cloud]) {
      const targets = asset.nodes.get(n.uuid).getComponent(MorphWeights);
      expect(Array.from(targets.weights)).toEqual(n.morphTargetInfluences);
      expect(targets.targetNames).toEqual(Object.keys(n.morphTargetDictionary));
    }
    mesh.morphTargetInfluences[0] = 0.25;
    const native = asset.nodes.get(mesh.uuid);
    native.morphTargetWeights[0] = 0.25;
    const mixed = native.updateCpuGeometry(undefined, undefined, true);
    for (let i = 0; i < 3; i++) {
      expect(Array.from(mixed.positions.slice(3 * i, 3 * i + 3))).toEqual(
        mesh.getVertexPosition(i, new T.Vector3()).toArray(),
      );
    }
  } finally {
    asset.dispose();
  }
});

it("preserves level distances on copy and picks the active mesh as the camera moves", () => {
  const original = new T.LOD(),
    scene = new T.Scene(),
    eye = new T.PerspectiveCamera();
  for (const distance of [0, 2, 5]) {
    const mesh = new T.Mesh(new T.PlaneGeometry(2, 2));
    mesh.name = "mesh-" + distance;
    mesh.position.z = -distance / 4;
    original.addLevel(mesh, distance);
  }
  scene.add(eye, original);
  scene.updateMatrixWorld(true);
  const asset = parseThreeObject(scene.toJSON());
  try {
    const copy = new T.LOD();
    copy.copy(original);
    copy.updateMatrixWorld(true);
    const native = cloneSceneNode(asset.nodes.get(original.uuid));
    const camera = asset.nodes.get(eye.uuid);
    for (const d of [6, 1, 3]) {
      eye.position.z = d;
      eye.updateMatrixWorld(true);
      copy.update(eye);
      camera.position.set(0, 0, d);
      native.update(camera);
      expect(native.getCurrentLevel()).toBe(copy.getCurrentLevel());
      expect(native.levelAtDistance(d).name).toBe(
        copy.getObjectForDistance(d).name,
      );
      const expected = [];
      copy.raycast(
        new T.Raycaster(new T.Vector3(0.1, 0.2, d), new T.Vector3(0, 0, -1)),
        expected,
      );
      compare(
        new SceneRaycaster()
          .set(new Vector3(0.1, 0.2, d), new Vector3(0, 0, -1))
          .intersectObject(native, false),
        expected,
      );
    }
    for (const d of [2, 2, 5])
      expect(native.removeLevel(d)).toBe(copy.removeLevel(d));
    expect(native.levels.map((l) => l.distance)).toEqual(
      copy.levels.map((l) => l.distance),
    );
    expect(original.levels).toHaveLength(3);
  } finally {
    asset.dispose();
  }
});
