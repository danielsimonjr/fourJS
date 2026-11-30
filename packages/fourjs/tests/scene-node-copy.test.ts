import * as three from "three";
import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import {
  Bone,
  DirectionalLight,
  Group,
  Gyroscope,
  HemisphereLight,
  LightProbe,
  LOD,
  MorphWeights,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  RectAreaLight,
  Scene,
  SpotLight,
  setSpotShadowProjection,
  resolveWorldTransform,
  setNodeWorldMatrix,
} from "@fourjs/scene";
import { BufferGeometry } from "@fourjs/geometry";
import {
  Mesh,
  getSceneBackgroundColor,
  getSceneFog,
  setSceneBackgroundColor,
  setSceneFog,
} from "@fourjs/render";
import { UnlitMaterial } from "@fourjs/materials";
import { cloneSceneNode, copySceneNode } from "../src/index.js";
it("preserves r187 clone and copy identities, hierarchy and mesh asset aliases while detaching mutable state", () => {
  const src = new Group(),
    rg = new three.Group(),
    geometry = new BufferGeometry({ positions: new Float32Array(9) }),
    material = new UnlitMaterial(),
    rm = new three.MeshBasicMaterial(),
    rgeom = new three.BufferGeometry(),
    rmesh = new three.Mesh(rgeom, [rm, rm]),
    mesh = new Mesh(geometry, [material, material]);
  src.add(mesh);
  rg.add(rmesh);
  for (const n of [rg, src]) {
    n.name = "root";
    n.position.set(2, 3, 4);
  }
  src.metadata = { nested: { values: [1, 2] } };
  rg.userData = structuredClone(src.metadata);
  mesh.addComponent(new MorphWeights(2));
  mesh.morphTargetWeights![0] = 0.4;
  rmesh.morphTargetInfluences = [0.4, 0];
  const copy = cloneSceneNode(src),
    reference = rg.clone(),
    n = copy.children[0] as Mesh<UnlitMaterial[]>,
    r = reference.children[0] as typeof rmesh;
  expect(copy.id).not.toBe(src.id);
  expect(copy.parent).toBeNull();
  expect(copy.position.toArray()).toEqual(reference.position.toArray());
  expect(n.bindGeometry === geometry).toBe(r.geometry === rgeom);
  expect(n.material === mesh.material).toBe(r.material === rmesh.material);
  expect(n.material[0]).toBe(material);
  expect(n.material[1]).toBe(material);
  n.morphTargetWeights![0] = 1;
  expect(mesh.morphTargetWeights![0]).toBeCloseTo(0.4);
  (copy.metadata.nested as { values: number[] }).values.push(8);
  expect(src.metadata).toEqual(rg.userData);
  const target = new Group(),
    existing = new Group(),
    parent = new Group();
  parent.add(target);
  target.add(existing);
  const id = target.id;
  copySceneNode(target, src, { recursive: false });
  expect(target.children).toEqual([existing]);
  copySceneNode(target, src);
  expect(target.id).toBe(id);
  expect(target.parent).toBe(parent);
  expect(target.children[0]).toBe(existing);
  expect(target.children[1]).not.toBe(mesh);
});
it("copies camera projection and manual transforms without sharing view offsets or cached matrices", () => {
  for (const camera of [new OrthographicCamera(), new PerspectiveCamera()]) {
    camera.setViewOffset(100, 80, 4, 5, 20, 15);
    camera.near = 0.4;
    camera.zoom = 1.5;
    camera.updateProjectionMatrix();
    camera.transform.matrixAutoUpdate = false;
    camera.transform.setLocalMatrix(new Matrix4().makeTranslation(2, 3, 4));
    setNodeWorldMatrix(camera, new Matrix4().makeTranslation(7, 8, 9));
    const c = cloneSceneNode(camera);
    expect(c.view).toEqual(camera.view);
    expect(c.view).not.toBe(camera.view);
    expect(c.projectionMatrix.equals(camera.projectionMatrix)).toBe(true);
    expect(c.projectionMatrix).not.toBe(camera.projectionMatrix);
    expect(resolveWorldTransform(c).elements[12]).toBe(7);
    expect(c.transform.localMatrix.elements[12]).toBe(2);
  }
});
it("retains scene settings and builds independent LOD levels and mutable light data", () => {
  const scene = new Scene(),
    lod = new LOD(),
    sun = new DirectionalLight(),
    far = new Gyroscope();
  lod.addLevel(sun, 0);
  lod.addLevel(far, 4, 0.2);
  lod.initialLevel = far;
  lod.autoUpdate = false;
  scene.add(
    lod,
    new PointLight(),
    new SpotLight(),
    new RectAreaLight(),
    new HemisphereLight(),
    new LightProbe(),
    new Bone(),
  );
  sun.shadow.mapSize = 256;
  sun.intensity = 2;
  scene.ambientLight[1] = 0.7;
  setSceneBackgroundColor(scene, [0.2, 0.3, 0.4]);
  setSceneFog(scene, { kind: "exp2", density: 0.04, color: [0.1, 0.2, 0.3] });
  const c = cloneSceneNode(scene),
    levels = (c.children[0] as LOD).levels;
  expect(c.ambientLight).toEqual(scene.ambientLight);
  expect(c.ambientLight).not.toBe(scene.ambientLight);
  expect(getSceneBackgroundColor(c)).toEqual(getSceneBackgroundColor(scene));
  expect(getSceneFog(c)?.color).not.toBe(getSceneFog(scene)?.color);
  expect(levels.map((l) => l.distance)).toEqual([0, 4]);
  expect(levels[0].node).not.toBe(sun);
  expect((levels[0].node as DirectionalLight).shadow.mapSize).toBe(256);
  expect((c.children[0] as LOD).initialLevel).toBe(levels[1].node);
});
it("rejects incompatible copies and unregistered classes before appending children", () => {
  class Custom extends Group {}
  expect(() => cloneSceneNode(new Custom())).toThrow(/unregistered/);
  expect(() => copySceneNode(new Custom(), new Custom())).toThrow(
    /unregistered/,
  );
  expect(() => copySceneNode(new Group(), new Scene())).toThrow(/same class/);
  const a = new Group();
  expect(() => copySceneNode(a, a)).toThrow(/distinct/);
});

it("clones authored light decay and independently copies spot shadow projection", () => {
  const spot = new SpotLight({ decay: 0 });
  setSpotShadowProjection(spot, 0.7, 1.3);
  const copy = cloneSceneNode(spot);
  expect(copy.decay).toBe(0);
  expect(copy.shadowProjection).toEqual(spot.shadowProjection);
  expect(copy.shadowProjection).not.toBe(spot.shadowProjection);
  copySceneNode(copy, new SpotLight());
  expect(copy.shadowProjection).toBeUndefined();
  expect(copy.decay).toBeUndefined();
});
