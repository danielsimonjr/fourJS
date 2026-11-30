import { expect, it } from "vitest";
import * as three from "three";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  Bone,
  Group,
  MorphWeights,
  OrthographicCamera,
  Skeleton,
} from "@fourjs/scene";
import { FrustumArray, Mesh } from "../src/index.js";

it("matches r187 visibility as an animated bone carries a GPU mesh between two disjoint frusta", () => {
  const positions = Float32Array.of(-0.25, 0, -3, 0.25, 0, -3, 0, 0.25, -3);
  const joints = new Uint16Array(12),
    weights = Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0);
  const positions1 = positions.map((v, i) => (i % 3 === 1 ? v + 6 : v));
  const geometry = new BufferGeometry({
    positions,
    positions1,
    joints,
    weights,
  });
  const mesh = new Mesh(geometry, new UnlitMaterial()),
    bone = new Bone(),
    root = new Group();
  const morph = mesh.addComponent(new MorphWeights([0]));
  root.add(mesh);
  mesh.add(bone);
  mesh.skeleton = new Skeleton([bone]);
  const rg = new three.BufferGeometry();
  rg.morphAttributes.position = [new three.BufferAttribute(positions1, 3)];
  rg.setAttribute("position", new three.BufferAttribute(positions, 3));
  rg.setAttribute("skinIndex", new three.BufferAttribute(joints, 4));
  rg.setAttribute("skinWeight", new three.BufferAttribute(weights, 4));
  const ref = new three.SkinnedMesh(rg, new three.MeshBasicMaterial()),
    joint = new three.Bone(),
    parent = new three.Group();
  parent.add(ref);
  ref.add(joint);
  ref.bind(new three.Skeleton([joint]));
  root.transform.position.set(2, 0, 0);
  parent.position.x = 2;
  const nativeViews = [],
    referenceViews = [];
  for (const x of [0, 8]) {
    const native = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 1,
      far: 6,
    });
    native.transform.position.set(x, 0, 0);
    nativeViews.push(native);
    const camera = new three.OrthographicCamera(-1, 1, 1, -1, 1, 6);
    camera.position.x = x;
    camera.updateMatrixWorld();
    referenceViews.push(camera);
  }
  const f = new FrustumArray().setFromCameras(nativeViews);
  const rf = new three.FrustumArray().setFromArrayCamera(
    new three.ArrayCamera(referenceViews),
  );
  const results = [];
  for (const dx of [-2, 2, 6, 12, -2]) {
    bone.transform.position.set(dx, 0, 0);
    joint.position.x = dx;
    parent.updateMatrixWorld(true);
    ref.computeBoundingSphere();
    const hit = f.intersectsObject(mesh);
    results.push(hit);
    expect(hit).toBe(rf.intersectsObject(ref));
  }
  expect(results).toEqual([true, false, true, false, true]);
  for (const weight of [1, 0]) {
    morph.weights[0] = ref.morphTargetInfluences[0] = weight;
    ref.computeBoundingSphere();
    expect(f.intersectsObject(mesh)).toBe(rf.intersectsObject(ref));
    expect(f.intersectsObject(mesh)).toBe(weight === 0);
  }
  expect(mesh.geometry).toBe(geometry);
  expect(mesh.preferredSkinningMode).toBe("gpu");
  mesh.dispose();
});
