import { expect, it } from "vitest";
import { liveGeometryCount } from "@fourjs/geometry";
import { liveMaterialCount } from "@fourjs/materials";
import { CameraFacingSprite, liveTextureCount } from "@fourjs/render";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";

const counts = () => [
  liveGeometryCount(),
  liveMaterialCount(),
  liveTextureCount(),
];
const sample = () => new F.DataTexture(Uint8Array.of(255, 128, 64, 128), 1, 1);

it.each(["sprite", "default sprite"])(
  "round-trips the r187 %s JSON through a native camera-facing quad",
  (name) => {
    const before = counts();
    const record = recorded(
      new URL("./three-object-draw-json.test.mjs", import.meta.url).href,
    )(name);
    const sprite = new F.ObjectLoader().parse(record);
    expect(sprite).toBeInstanceOf(F.Sprite);
    expect(sprite.native).toBeInstanceOf(CameraFacingSprite);
    expect(sprite.material).toBeInstanceOf(F.SpriteMaterial);
    expect(sprite.native.anchor.toArray()).toEqual(record.object.center);
    expect(sprite.native.screenRotation).toBe(record.materials[0].rotation);
    expect(sprite.native.sizeAttenuation).toBe(
      record.materials[0].sizeAttenuation,
    );
    expect(sprite.native.renderOrder).toBe(record.object.renderOrder);
    const data = sprite.toJSON();
    expect(data.materials).toEqual(record.materials);
    expect(data.geometries).toBeUndefined();
    const { matrix, ...fields } = record.object;
    expect(data.object).toMatchObject(fields);
    for (const [i, x] of matrix.entries())
      expect(data.object.matrix[i]).toBeCloseTo(x, 5);
    sprite.dispose();
    sprite.material.dispose();
    expect(counts()).toEqual(before);
  },
);

it.each(["perspective", "orthographic"])(
  "matches r187 %s sprite UVs and ray distance including anchor, rotation and visibility masks",
  (name) => {
    const ref = recorded(
      new URL("./scene-raycaster.test.ts", import.meta.url).href,
    )(name + " sprite");
    const root = new F.ObjectLoader().parse(ref.scene);
    root.updateMatrixWorld();
    const camera = root.getObjectByProperty("uuid", ref.eye);
    const sprite = root.getObjectByProperty("uuid", ref.sprite);
    const ray = new F.Raycaster();
    expect(() => ray.intersectObject(sprite)).toThrow(/camera/);
    ray.setFromCamera({ x: 0.04, y: 0.03 }, camera);
    const hits = ray.intersectObject(root);
    expect(hits).toHaveLength(1);
    const hit = hits[0];
    expect(hit.object).toBe(sprite);
    expect(hit.distance).toBeCloseTo(ref.distance, 5);
    expect(hit.uv).toBeInstanceOf(F.Vector2);
    expect(hit.point).toBeInstanceOf(F.Vector3);
    expect(hit.uv.x).toBeCloseTo(ref.uv[0], 5);
    expect(hit.uv.y).toBeCloseTo(ref.uv[1], 5);
    expect(hit.face).toBeUndefined();
    ray.far = hit.distance / 2;
    expect(ray.intersectObject(root)).toEqual([]);
    ray.far = Infinity;
    ray.near = hit.distance + 1;
    expect(ray.intersectObject(root)).toEqual([]);
    ray.near = 0;
    sprite.layers.set(2);
    expect(ray.intersectObject(sprite)).toEqual([]);
    ray.layers.enable(2);
    expect(ray.intersectObject(sprite)).toHaveLength(1);
    const frustum = new F.Frustum().setFromProjectionMatrix(
      new F.Matrix4().multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    );
    expect(sprite.intersectsFrustum(frustum)).toBe(true);
    sprite.position.x += 300;
    sprite.updateMatrixWorld();
    expect(sprite.intersectsFrustum(frustum)).toBe(false);
    sprite.dispose();
    sprite.material.dispose();
  },
);

it("tracks live tint, center, transform and map edits without stale UVs or retaining shared maps", () => {
  const before = counts();
  const sprite = new F.Sprite();
  const material = sprite.material;
  expect(material.isSpriteMaterial && sprite.isSprite).toBe(true);
  expect(material.transparent).toBe(true);
  const white = material.native.texture;
  expect([...white.data]).toEqual([255, 255, 255, 255]);
  expect(sprite.geometry.getAttribute("position").getX(0)).toBe(-0.5);
  sprite.center.set(0.75, 0.25);
  expect(sprite.geometry.getAttribute("position").getX(0)).toBe(-0.75);
  material.color.setRGB(0.125, 0.25, 0.5);
  material.color.b = 1;
  expect(material.native.tint).toEqual([0.125, 0.25, 1, 1]);
  const map = sample();
  material.setValues({
    map,
    opacity: 0.4,
    rotation: Math.PI,
    sizeAttenuation: false,
    alphaTest: 0.5,
    alphaHash: true,
  });
  expect(material.native.alphaMask).toBe(-1.5);
  expect(material.native.texture).toBe(map.native);
  map.offset.set(0.25, 0.125);
  map.repeat.set(0.5, 0.5);
  sprite.syncResources();
  const quad = sprite.native.geometry;
  const expected = [0.25, 0.125, 0.75, 0.125, 0.75, 0.625, 0.25, 0.625];
  expect([...quad.uvs]).toEqual(expected);
  const version = quad.version;
  sprite.syncResources();
  expect(quad.version).toBe(version);
  sprite.center.x = 0;
  sprite.syncResources();
  expect([...quad.uvs]).toEqual(expected);
  map.offset.x = 0.5;
  sprite.syncResources();
  expect(quad.uvs[0]).toBe(0.5);
  map.matrixAutoUpdate = false;
  map.matrix.identity();
  sprite.syncResources();
  expect(quad.uvs[0]).toBe(0);
  const clone = material.clone();
  const copy = new F.SpriteMaterial().copy(material);
  expect(clone.uuid).not.toBe(material.uuid);
  expect(copy.map).toBe(map);
  expect(clone.rotation).toBe(Math.PI);
  expect(clone.sizeAttenuation).toBe(false);
  expect(clone.opacity).toBe(0.4);
  map.channel = 1;
  expect(() => sprite.syncResources()).toThrow(/UV channel/);
  expect(() => new F.SpriteMaterial({ map })).toThrow(/UV channel/);
  map.channel = 0;
  material.map = null;
  material.alphaTest = 0;
  expect(material.native.texture).toBe(white);
  expect(material.native.alphaCutoff).toBeNull();
  expect(sprite.geometry.native.uvs[2]).toBe(1);
  sprite.material = copy;
  sprite.syncResources();
  expect(sprite.native.material).toBe(copy.native);
  sprite.dispose();
  expect(quad.disposed).toBe(true);
  expect(copy.native.disposed).toBe(false);
  for (const m of [material, copy, clone]) m.dispose();
  expect(white.disposed).toBe(true);
  expect(map.native.disposed).toBe(false);
  map.dispose();
  expect(counts()).toEqual(before);
});

it("shares materials but keeps anchor and generated geometry independent across cloning and Object JSON", () => {
  const before = counts();
  const map = sample();
  const material = new F.SpriteMaterial({
    map,
    rotation: 0.25,
    sizeAttenuation: false,
    alphaHash: true,
    alphaTest: 0.375,
  });
  const first = new F.Sprite(material);
  first.add(new F.Group());
  first.center.x = 0.125;
  const second = first.clone(false);
  expect(second.children).toEqual([]);
  expect(second.material).toBe(first.material);
  expect(second.geometry).not.toBe(first.geometry);
  first.center.x = 0.25;
  expect(second.center.x).toBe(0.125);
  const doc = JSON.parse(JSON.stringify(new F.Scene().add(first, second)));
  expect(doc.materials).toHaveLength(1);
  expect(doc.textures).toHaveLength(1);
  expect(doc.images).toHaveLength(1);
  const [a, b] = new F.ObjectLoader().parse(doc).children;
  expect(a.material).toBe(b.material);
  expect(a.material.map.image.data).toEqual(map.image.data);
  expect(a.material.alphaHash).toBe(true);
  expect(a.material.alphaTest).toBe(0.375);
  expect(a.center.toArray()).toEqual([0.25, 0.5]);
  expect(b.center.toArray()).toEqual([0.125, 0.5]);
  for (const node of [a, b, first, second]) node.dispose();
  for (const m of [a.material, material]) {
    m.dispose();
    m.map.dispose();
  }
  expect(counts()).toEqual(before);
});

it("rejects malformed sprite state and frees partial objects during JSON import", () => {
  const before = counts();
  expect(() => new F.SpriteMaterial({ rotation: Infinity })).toThrow(/finite/);
  expect(() => new F.SpriteMaterial({ alphaTest: -1 })).toThrow(/cutoff/);
  expect(() => new F.SpriteMaterial({ vertexColors: true })).toThrow(
    /color stream/,
  );
  expect(() => new F.SpriteMaterial({ wireframe: true })).toThrow(/wireframe/);
  expect(() => new F.SpriteMaterial({ alphaMap: {} })).toThrow(/color map/);
  const loader = new F.ObjectLoader();
  const doc = {
    materials: [{ type: "SpriteMaterial", uuid: "mat" }],
    object: { type: "Sprite", material: "mat" },
  };
  const valid = loader.parse(doc);
  expect(valid.center.toArray()).toEqual([0.5, 0.5]);
  valid.dispose();
  valid.material.dispose();
  doc.object.center = [0.7];
  expect(() => loader.parse(doc)).toThrow();
  doc.object.center = [0, 0];
  doc.object.children = [{ type: "notAChild" }];
  expect(() => loader.parse(doc)).toThrow(/object/);
  doc.materials[0].type = "PointsMaterial";
  expect(() => loader.parse(doc)).toThrow(/SpriteMaterial/);
  expect(counts()).toEqual(before);
});

it("borrows a render target while refusing to embed its live pixels in JSON", () => {
  const before = counts();
  const target = new F.WebGLRenderTarget(2, 2);
  const sprite = new F.Sprite(new F.SpriteMaterial({ map: target.texture }));
  sprite.syncResources();
  expect(sprite.native.material.texture).toBe(target.texture);
  expect(() => sprite.toJSON()).toThrow(/Render target/);
  sprite.dispose();
  sprite.material.dispose();
  expect(target.native.disposed).toBe(false);
  target.dispose();
  expect(counts()).toEqual(before);
});
