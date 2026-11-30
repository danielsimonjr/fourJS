import { AnimationMixer } from "@fourjs/animation";
import {
  buildRenderList,
  CameraFacingSprite,
  Mesh,
  PointCloud,
} from "@fourjs/render";
import { Group, PerspectiveCamera, resolveWorldTransform } from "@fourjs/scene";
import * as THREE from "three";
import { expect, it } from "vitest";
import { createThreeObjectLoader, parseThreeObject } from "../src/index.js";

function producer() {
  const scene = new THREE.Scene(),
    parent = new THREE.Group(),
    g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3),
  );
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.addGroup(0, 3, 0);
  g.addGroup(3, 3, 1);
  g.morphAttributes.position = [g.getAttribute("position").clone()];
  g.morphAttributes.position[0].name = "Smile";
  const red = new THREE.MeshBasicMaterial({ color: 0xff0000 }),
    blue = new THREE.MeshStandardMaterial({ color: 0x0000ff });
  const left = new THREE.Mesh(g, [red, blue]),
    right = new THREE.Mesh(g, red);
  parent.position.set(3, -2, 1);
  parent.rotation.z = 0.6;
  parent.scale.set(-2, 3, 1);
  left.position.set(-1, 0, 0);
  left.pivot = new THREE.Vector3(0.4, 0.5, 0);
  left.rotation.z = 0.3;
  left.layers.set(2);
  left.userData = { kind: "hero" };
  left.castShadow = true;
  left.morphTargetInfluences![0] = 0.4;
  right.position.set(2, 0, 0);
  right.visible = false;
  right.updateMatrix();
  right.matrixAutoUpdate = false;
  right.matrix.elements[4] = 0.2;
  parent.add(left, right);
  scene.add(parent);
  const clip = new THREE.AnimationClip("shape", 1, [
    new THREE.NumberKeyframeTrack(
      ".morphTargetInfluences[Smile]",
      [0, 1],
      [0, 1],
    ),
  ]);
  left.animations = [clip];
  scene.updateMatrixWorld(true);
  return {
    scene,
    left,
    right,
    parent,
    red,
    blue,
    g,
    clip,
    json: JSON.parse(JSON.stringify(scene.toJSON())),
  };
}
it("imports an actual Three scene, shares UUID resources, and submits each geometry group with its authored material", async () => {
  const p = producer(),
    oracle = new THREE.ObjectLoader().parse(p.json);
  const asset = await createThreeObjectLoader().load(
    new Response(JSON.stringify(p.json)),
    "stage.json",
  );
  const left = asset.nodes.get(p.left.uuid)!,
    right = asset.nodes.get(p.right.uuid)!,
    parent = asset.nodes.get(p.parent.uuid)!;
  expect(asset.root.children[0]).toBe(parent);
  expect(parent.children).toEqual([left, right]);
  expect(left).toBeInstanceOf(Mesh);
  expect(right).toBeInstanceOf(Mesh);
  const l = left as Mesh,
    r = right as Mesh;
  expect(l.geometry).toBe(r.geometry);
  expect(l.geometry).toBe(asset.geometries.get(p.g.uuid)!.geometry);
  expect(l.material).toEqual([
    r.material,
    asset.materials.get(p.blue.uuid)!.material,
  ]);
  expect(l.visible).toBe(true);
  expect(r.visible).toBe(false);
  expect(l.layers).toBe(4);
  expect(l.castShadow).toBe(true);
  expect(r.receiveShadow).toBe(false);
  expect(l.metadata.kind).toBe("hero");
  oracle.updateMatrixWorld(true);
  for (const n of [p.left, p.right, p.parent]) {
    const reference = oracle.getObjectByProperty("uuid", n.uuid)!;
    reference.updateWorldMatrix(true, false);
    const native = resolveWorldTransform(asset.nodes.get(n.uuid)!).elements;
    for (let i = 0; i < 16; i++)
      expect(native[i]).toBeCloseTo(reference.matrixWorld.elements[i], 5);
  }
  const items = buildRenderList(asset.root, []);
  expect(items.map((item) => item.material)).toEqual(l.material);
  expect(items.map((item) => item.drawStart ?? 0)).toEqual([0, 3]);
  expect(items.map((item) => item.drawCount)).toEqual([3, 3]);
  expect(l.morphTargetWeights?.[0]).toBeCloseTo(0.4);
  const clip = asset.animations.get(p.clip.uuid)!;
  expect(asset.nodeAnimations.get(l)).toEqual([clip]);
  new AnimationMixer(asset.animationTarget(l)).play(clip).seek(0.75);
  expect(l.morphTargetWeights?.[0]).toBeCloseTo(0.75);
  const host = new Group();
  host.add(asset.root);
  asset.dispose();
  asset.dispose();
  expect(host.children.length).toBe(0);
  expect(l.geometry.disposed).toBe(true);
  expect(r.material.disposed).toBe(true);
});
it("rejects missing or duplicate references and unsupported node families", () => {
  const p = producer();
  for (const object of [
    {
      ...p.json.object,
      children: [p.json.object.children[0], p.json.object.children[0]],
    },
    { uuid: "x", type: "Mesh", geometry: "missing", material: p.red.uuid },
    {
      uuid: "x",
      type: "CustomSurface",
      geometry: p.g.uuid,
      material: p.red.uuid,
    },
    { uuid: "x", type: "Group", animations: ["missing"] },
    { uuid: "x", type: "Mesh", geometry: p.g.uuid, material: "missing" },
    { uuid: "x", type: "Group", matrix: [1, 2] },
  ]) {
    expect(() => parseThreeObject({ ...p.json, object })).toThrow();
  }
  expect(() =>
    parseThreeObject({
      ...p.json,
      geometries: [...p.json.geometries, ...p.json.geometries],
    }),
  ).toThrow(/Duplicate/);
  expect(() => parseThreeObject({ ...p.json, animations: "invalid" })).toThrow(
    /array/,
  );
});
it("loads root groups and explicit translation, quaternion and scale", () => {
  const asset = parseThreeObject({
    object: {
      uuid: "root",
      type: "Object3D",
      position: [2, 3, 4],
      quaternion: [0, 1, 0, 0],
      scale: [1, 2, 3],
    },
  });
  expect(asset.root.id).toBe("root");
  expect(asset.root.position.z).toBe(4);
  expect(asset.root.rotation.y).toBe(1);
  expect(asset.root.scale.y).toBe(2);
  asset.dispose();
});

it("reads a Three producer's shared points, connected, closed and independent indexed lines", () => {
  const scene = new THREE.Scene(),
    geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3),
  );
  geometry.setIndex([2, 0, 3, 1]);
  geometry.addGroup(0, 2, 0);
  geometry.addGroup(2, 2, 1);
  const lineMaterial = new THREE.LineBasicMaterial({ color: 0xff0000 }),
    pointMaterial = new THREE.PointsMaterial({
      size: 5,
      sizeAttenuation: false,
    });
  const line = new THREE.Line(geometry, lineMaterial),
    copy = line.clone(),
    loop = new THREE.LineLoop(geometry, lineMaterial),
    segments = new THREE.LineSegments(geometry, lineMaterial),
    points = new THREE.Points(geometry, pointMaterial);
  const grouped = new THREE.Line(geometry, [lineMaterial, lineMaterial]);
  scene.add(line, copy, loop, segments, points, grouped);
  const json = JSON.parse(JSON.stringify(scene.toJSON()));
  expect(
    new THREE.ObjectLoader().parse(json).children.map((c) => c.type),
  ).toEqual(scene.children.map((c) => c.type));
  const asset = parseThreeObject(json),
    get = (i: string) => asset.nodes.get(i) as Mesh;
  expect([...get(line.uuid).geometry.indices!]).toEqual([2, 0, 0, 3, 3, 1]);
  expect(get(copy.uuid).geometry).toBe(get(line.uuid).geometry);
  expect([...get(loop.uuid).geometry.indices!]).toEqual([
    2, 0, 0, 3, 3, 1, 1, 2,
  ]);
  expect([...get(segments.uuid).geometry.indices!]).toEqual([2, 0, 3, 1]);
  const cloud = asset.nodes.get(points.uuid) as PointCloud;
  expect(cloud.source).toBe(asset.geometries.get(geometry.uuid)!.geometry);
  expect(cloud.material.size).toBe(5);
  expect(cloud.material.sizeAttenuation).toBe(false);
  expect(
    asset.nodes
      .get(grouped.uuid)!
      .children.map((c) => [...(c as Mesh).geometry.indices!]),
  ).toEqual([
    [2, 0],
    [3, 1],
  ]);
  asset.dispose();
});

it("splits Three dashed lines using authored vertex distances and interpolates colors", () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 4, 0, 0], 3),
  );
  g.setAttribute(
    "color",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1], 3),
  );
  const l = new THREE.Line(
    g,
    new THREE.LineDashedMaterial({
      dashSize: 1,
      gapSize: 1,
      vertexColors: true,
    }),
  ).computeLineDistances();
  const asset = parseThreeObject(l.toJSON());
  const geometry = (asset.root as Mesh).geometry;
  expect([...geometry.positions]).toEqual([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0]);
  expect([...geometry.colors!].filter((_, i) => i % 4 === 0)).toEqual([
    0, 0.25, 0.5, 0.75,
  ]);
  asset.dispose();
});

it("keeps shared mesh triangles and point/line views independent, including odd unindexed segments", () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 2, 0, 0], 3),
  );
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()),
    points = new THREE.Points(geometry, new THREE.PointsMaterial()),
    segments = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial());
  const scene = new THREE.Group().add(mesh, points, segments),
    asset = parseThreeObject(scene.toJSON());
  const base = (asset.nodes.get(mesh.uuid) as Mesh).geometry,
    cloud = asset.nodes.get(points.uuid) as PointCloud,
    lines = (asset.nodes.get(segments.uuid) as Mesh).geometry;
  expect(base.mode).toBe("triangles");
  expect(base.indices).toBeUndefined();
  expect(cloud.source.positions).toBe(base.positions);
  expect(lines.indices).toEqual(Uint16Array.of(0, 1));
  asset.dispose();
});

it("handles descending and constant lineDistance, missing distances and bounded subdivision", () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 4, 0, 0], 3),
  );
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0], 2));
  g.setAttribute("uv1", new THREE.Float32BufferAttribute([0, 1, 1, 1], 2));
  const mat = new THREE.LineDashedMaterial({ dashSize: 1, gapSize: 1 });
  const l = new THREE.Line(g, mat);
  function read() {
    const asset = parseThreeObject(l.toJSON());
    const geometry = (asset.root as Mesh).geometry;
    const snapshot = {
      positions: geometry.positions,
      uvs: geometry.uvs,
      uvs1: geometry.uvs1,
      indices: geometry.indices,
    };
    asset.dispose();
    return snapshot;
  }
  expect(read().indices).toEqual(Uint16Array.of(0, 1));
  const dist = (a: number, b: number) =>
    g.setAttribute("lineDistance", new THREE.Float32BufferAttribute([a, b], 1));
  dist(4, 0);
  expect([...read().uvs!]).toEqual([0.25, 0, 0.5, 0, 0.75, 0, 1, 0]);
  dist(0.5, 0.5);
  expect([...read().uvs1!]).toEqual([0, 1, 1, 1]);
  dist(1.5, 1.5);
  expect(read().positions.length).toBe(0);
  dist(0, 4e6);
  expect(read).toThrow(/subdivision limit/);
  mat.gapSize = -1;
  expect(read).toThrow(/dashSize/);
});

it("preserves authored Euler turns and axis order through component animation", () => {
  const initial = new THREE.Euler(2 * Math.PI + 0.5, -0.2, 0.4, "YZX");
  const clip = new THREE.AnimationClip("turn", 1, [
    new THREE.NumberKeyframeTrack(".rotation[y]", [0, 1], [-0.2, 0.8]),
  ]);
  const asset = parseThreeObject({
    object: {
      type: "Group",
      uuid: "root",
      rotation: initial.toArray(),
      animations: [clip.uuid],
    },
    animations: [clip.toJSON()],
  });
  asset.root.transformAuthority = "animation";
  const result = new AnimationMixer(asset.animationTarget()).play(
    asset.animations.get(clip.uuid),
  );
  result.seek(0.5);
  initial.y = 0.3;
  const q = new THREE.Quaternion().setFromEuler(initial);
  expect(asset.root.rotation.x).toBeCloseTo(q.x, 6);
  expect(asset.root.rotation.y).toBeCloseTo(q.y, 6);
  expect(asset.root.rotation.z).toBeCloseTo(q.z, 6);
  expect(asset.root.rotation.w).toBeCloseTo(q.w, 6);
  for (const rotation of [
    [0, 0],
    [0, 0, 0, "BAD"],
  ])
    expect(() =>
      parseThreeObject({ object: { type: "Group", uuid: "n", rotation } }),
    ).toThrow(/Euler/);
});

it("imports Three billboard materials, rotated UVs and centers and matches both perspective sizing modes", () => {
  const tex = new THREE.DataTexture(
    new Uint8Array([100, 110, 120, 255, 130, 140, 150, 255]),
    2,
    1,
  );
  tex.offset.set(0.2, 0.3);
  tex.rotation = 0.4;
  tex.center.set(0.3, 0.1);
  tex.updateMatrix();
  const mat = new THREE.SpriteMaterial({
    map: tex,
    rotation: 0.6,
    color: 0x4080c0,
    opacity: 0.7,
    sizeAttenuation: false,
  });
  const sprite = new THREE.Sprite(mat),
    copy = new THREE.Sprite(mat),
    plain = new THREE.Sprite();
  sprite.center.set(0.25, 0.8);
  sprite.position.set(1, 2, -5);
  sprite.scale.set(3, 2, 1);
  const group = new THREE.Group().add(sprite, copy, plain);
  group.updateMatrixWorld(true);
  const asset = parseThreeObject(JSON.parse(JSON.stringify(group.toJSON())));
  const actual = asset.nodes.get(sprite.uuid) as CameraFacingSprite,
    fallback = (asset.nodes.get(plain.uuid) as CameraFacingSprite).material
      .texture;
  expect(actual).toBeInstanceOf(CameraFacingSprite);
  expect(actual.material).toBe(
    (asset.nodes.get(copy.uuid) as CameraFacingSprite).material,
  );
  expect(actual.material.texture).toBe(
    asset.textureResources.textures.get(tex.uuid),
  );
  expect(actual.material.opacity).toBe(0.7);
  expect(actual.material.tint[1]).toBeCloseTo(mat.color.g, 6);
  expect([actual.anchor.x, actual.anchor.y]).toEqual(sprite.center.toArray());
  const expectedUv = new THREE.Vector2(0, 0).applyMatrix3(tex.matrix);
  expect(actual.geometry.uvs![0]).toBeCloseTo(expectedUv.x, 6);
  expect(actual.geometry.uvs![1]).toBeCloseTo(expectedUv.y, 6);
  const camera = new PerspectiveCamera();
  const world = resolveWorldTransform(actual);
  const oracle = (attenuate: boolean) =>
    new THREE.Matrix4()
      .makeRotationZ(mat.rotation)
      .scale(
        new THREE.Vector3(3, 2, 1).multiply(
          new THREE.Vector3(attenuate ? 1 : 5, attenuate ? 1 : 5, 1),
        ),
      )
      .setPosition(1, 2, -5);
  for (const attenuate of [false, true]) {
    actual.sizeAttenuation = attenuate;
    const m = actual.worldMatrixForView(camera, world);
    for (let i = 0; i < 16; i++)
      expect(m.elements[i]).toBeCloseTo(oracle(attenuate).elements[i], 6);
  }
  expect(fallback.disposed).toBe(false);
  asset.dispose();
  expect(fallback.disposed).toBe(true);
});

it("requires matching sprite and mesh materials and rejects unsupported sprite state", () => {
  const sprite = new THREE.Sprite(),
    json = sprite.toJSON();
  const meshMat = new THREE.MeshBasicMaterial().toJSON();
  expect(() =>
    parseThreeObject({
      ...json,
      materials: [{ ...meshMat, uuid: sprite.material.uuid }],
    }),
  ).toThrow(/SpriteMaterial/);
  const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial(),
    ),
    meshJson = mesh.toJSON();
  expect(() =>
    parseThreeObject({
      ...meshJson,
      materials: [{ ...sprite.material.toJSON(), uuid: mesh.material.uuid }],
    }),
  ).toThrow(/mesh or line material/);
  sprite.material.alphaTest = 0.4;
  sprite.material.alphaHash = true;
  const asset = parseThreeObject(sprite.toJSON()),
    m = (asset.root as CameraFacingSprite).material;
  expect(m.alphaCutoff).toBe(0.4);
  expect(m.alphaHash).toBe(true);
  asset.dispose();
  sprite.material.vertexColors = true;
  expect(() => parseThreeObject(sprite.toJSON())).toThrow(/vertexColors/);
});

it("restores a custom transform-only Object3D hierarchy with a legacy PointCloud child", () => {
  const scene = new THREE.Group(),
    host = new THREE.Object3D(),
    g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(1, 2, 3)]),
    point = new THREE.Points(g, new THREE.PointsMaterial({ size: 3 }));
  host.position.set(2, -3, 1);
  host.name = "tracker";
  host.layers.set(3);
  host.userData = { tag: "view" };
  host.add(point);
  scene.add(host);
  scene.updateMatrixWorld(true);
  const json = JSON.parse(JSON.stringify(scene.toJSON()));
  json.object.children[0].type = "TrackingAnchor";
  json.object.children[0].children[0].type = "PointCloud";
  const expected = new THREE.ObjectLoader().parse(json),
    asset = parseThreeObject(json),
    node = asset.nodes.get(host.uuid)!,
    cloud = asset.nodes.get(point.uuid) as PointCloud;
  expect(node).toBeInstanceOf(Group);
  expect(node.name).toBe("tracker");
  expect(node.metadata.tag).toBe("view");
  expect(node.layers).toBe(8);
  expect(cloud.parent).toBe(node);
  expect(cloud).toBeInstanceOf(PointCloud);
  expected.updateMatrixWorld(true);
  expect(Array.from(resolveWorldTransform(cloud).elements)).toEqual(
    expected.getObjectByProperty("uuid", point.uuid)!.matrixWorld.elements,
  );
  expect(cloud.source.vertexCount).toBe(1);
  expect(cloud.material.size).toBe(3);
  asset.dispose();
  for (const object of [
    { type: "Custom", skeleton: "rig" },
    { type: "Custom", pluginState: {} },
    { type: 0 },
    { type: "" },
  ])
    expect(() =>
      parseThreeObject({ object: { uuid: "x", ...object } }),
    ).toThrow(/Unsupported Three Object node/);
});
