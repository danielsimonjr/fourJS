import { AnimationMixer } from "@fourjs/animation";
import {
  buildRenderList,
  CameraFacingSprite,
  Mesh,
  PointCloud,
} from "@fourjs/render";
import { Group, PerspectiveCamera, resolveWorldTransform } from "@fourjs/scene";
import { expect, it } from "vitest";
import { createThreeObjectLoader, parseThreeObject } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);
/**
 * An r187 scene: a transformed parent holds two meshes that share a grouped,
 * morphable geometry and a red material. The left mesh also uses a blue one.
 */
function producer() {
  const json = reference("stage");
  const [parent] = json.object.children;
  const [left, right] = parent.children;
  const [red, blue] = json.materials;
  const [g] = json.geometries;
  const [clip] = json.animations;
  return { json, parent, left, right, red, blue, g, clip };
}
it("imports an actual Three scene, shares UUID resources, and submits each geometry group with its authored material", async () => {
  const p = producer();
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
  const worlds = reference("stage world matrices");
  for (const [index, n] of [p.left, p.right, p.parent].entries()) {
    const native = resolveWorldTransform(asset.nodes.get(n.uuid)!).elements;
    for (let i = 0; i < 16; i++)
      expect(native[i]).toBeCloseTo(worlds[index][i], 5);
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
  const json = reference("points and lines"),
    [line, copy, loop, segments, points, grouped] = json.object.children,
    [geometry] = json.geometries;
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
  const asset = parseThreeObject(reference("dashed line"));
  const geometry = (asset.root as Mesh).geometry;
  expect([...geometry.positions]).toEqual([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0]);
  expect([...geometry.colors!].filter((_, i) => i % 4 === 0)).toEqual([
    0, 0.25, 0.5, 0.75,
  ]);
  asset.dispose();
});

it("keeps shared mesh triangles and point/line views independent, including odd unindexed segments", () => {
  const doc = reference("mesh, points and segments"),
    [mesh, points, segments] = doc.object.children,
    asset = parseThreeObject(doc);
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
  const doc = reference("dashed line without distances");
  function read() {
    const asset = parseThreeObject(doc);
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
  const dist = (a: number, b: number) => {
    const { attributes } = doc.geometries[0].data;
    attributes.lineDistance = {
      ...attributes.uv1,
      itemSize: 1,
      array: [a, b],
    };
  };
  dist(4, 0);
  expect([...read().uvs!]).toEqual([0.25, 0, 0.5, 0, 0.75, 0, 1, 0]);
  dist(0.5, 0.5);
  expect([...read().uvs1!]).toEqual([0, 1, 1, 1]);
  dist(1.5, 1.5);
  expect(read().positions.length).toBe(0);
  dist(0, 4e6);
  expect(read).toThrow(/subdivision limit/);

  doc.materials[0].gapSize = -1;
  expect(read).toThrow(/dashSize/);
});

it("preserves authored Euler turns and axis order through component animation", () => {
  // An r187 clip that turns .rotation[y] from -0.2 to 0.8 in one second
  const clip = reference("turn clip");
  const asset = parseThreeObject({
    object: {
      type: "Group",
      uuid: "root",
      rotation: [2 * Math.PI + 0.5, -0.2, 0.4, "YZX"],
      animations: [clip.uuid],
    },
    animations: [clip],
  });
  asset.root.transformAuthority = "animation";
  const result = new AnimationMixer(asset.animationTarget()).play(
    asset.animations.get(clip.uuid),
  );
  result.seek(0.5);

  // The quaternion of Euler(2 * Math.PI + 0.5, 0.3, 0.4, "YZX")
  const [x, y, z, w] = reference("turned quaternion");
  expect(asset.root.rotation.x).toBeCloseTo(x, 6);
  expect(asset.root.rotation.y).toBeCloseTo(y, 6);
  expect(asset.root.rotation.z).toBeCloseTo(z, 6);
  expect(asset.root.rotation.w).toBeCloseTo(w, 6);
  for (const rotation of [
    [0, 0],
    [0, 0, 0, "BAD"],
  ])
    expect(() =>
      parseThreeObject({ object: { type: "Group", uuid: "n", rotation } }),
    ).toThrow(/Euler/);
});

it("imports Three billboard materials, rotated UVs and centers and matches both perspective sizing modes", () => {
  // Two sprites with one material and a plain one, with the material's green
  // channel, the transformed (0, 0) uv and both world matrices of the first
  const expected = reference("sprites"),
    [sprite, copy, plain] = expected.doc.object.children;
  const asset = parseThreeObject(expected.doc);
  const actual = asset.nodes.get(sprite.uuid) as CameraFacingSprite,
    fallback = (asset.nodes.get(plain.uuid) as CameraFacingSprite).material
      .texture;
  expect(actual).toBeInstanceOf(CameraFacingSprite);
  expect(actual.material).toBe(
    (asset.nodes.get(copy.uuid) as CameraFacingSprite).material,
  );
  expect(actual.material.texture).toBe(
    asset.textureResources.textures.get(expected.doc.textures[0].uuid),
  );
  expect(actual.material.opacity).toBe(0.7);
  expect(actual.material.tint[1]).toBeCloseTo(expected.green, 6);
  expect([actual.anchor.x, actual.anchor.y]).toEqual([0.25, 0.8]);
  expect(actual.geometry.uvs![0]).toBeCloseTo(expected.uv[0], 6);
  expect(actual.geometry.uvs![1]).toBeCloseTo(expected.uv[1], 6);
  const camera = new PerspectiveCamera();
  const world = resolveWorldTransform(actual);
  for (const attenuate of [false, true]) {
    actual.sizeAttenuation = attenuate;
    const m = actual.worldMatrixForView(camera, world);
    const matrix = attenuate ? expected.attenuated : expected.fixedSize;
    for (let i = 0; i < 16; i++)
      expect(m.elements[i]).toBeCloseTo(matrix[i], 6);
  }
  expect(fallback.disposed).toBe(false);
  asset.dispose();
  expect(fallback.disposed).toBe(true);
});

it("requires matching sprite and mesh materials and rejects unsupported sprite state", () => {
  // A Sprite, a Mesh, and a material saved from each
  const { json, meshJson, meshMat, spriteMat } = reference("sprite and mesh");
  expect(() =>
    parseThreeObject({
      ...json,
      materials: [{ ...meshMat, uuid: json.materials[0].uuid }],
    }),
  ).toThrow(/SpriteMaterial/);
  expect(() =>
    parseThreeObject({
      ...meshJson,
      materials: [{ ...spriteMat, uuid: meshJson.materials[0].uuid }],
    }),
  ).toThrow(/mesh or line material/);
  const [material] = json.materials;
  material.alphaTest = 0.4;
  material.alphaHash = true;
  const asset = parseThreeObject(json),
    m = (asset.root as CameraFacingSprite).material;
  expect(m.alphaCutoff).toBe(0.4);
  expect(m.alphaHash).toBe(true);
  asset.dispose();
  material.vertexColors = true;
  expect(() => parseThreeObject(json)).toThrow(/vertexColors/);
});

it("restores a custom transform-only Object3D hierarchy with a legacy PointCloud child", () => {
  // A points object under an Object3D whose type is renamed "TrackingAnchor",
  // and the world matrix r187 gives the points
  const { doc, world } = reference("custom parent"),
    [anchor] = doc.object.children;
  const asset = parseThreeObject(doc),
    node = asset.nodes.get(anchor.uuid)!,
    cloud = asset.nodes.get(anchor.children[0].uuid) as PointCloud;
  expect(node).toBeInstanceOf(Group);
  expect(node.name).toBe("tracker");
  expect(node.metadata.tag).toBe("view");
  expect(node.layers).toBe(8);
  expect(cloud.parent).toBe(node);
  expect(cloud).toBeInstanceOf(PointCloud);
  expect(Array.from(resolveWorldTransform(cloud).elements)).toEqual(world);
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
