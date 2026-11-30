import { describe, expect, it } from "vitest";
import { BufferGeometry, boxGeometry } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import { SpriteMaterial, UnlitMaterial } from "@fourjs/materials";
import {
  Group,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import { FrustumArray, Renderable, Sprite, Texture } from "../src/index.js";

function eye(x: number) {
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 1,
    far: 5,
  });
  const rig = new Group();
  rig.transform.position.set(x, 0, 0);
  rig.add(camera);
  return camera;
}
describe("pooled multi-camera frusta", () => {
  it("takes the union across disjoint views using each native camera's clip convention", () => {
    const a = eye(-4),
      b = eye(4),
      v = new FrustumArray(),
      p = new Vector3();
    v.setFromCameras(
      [
        createFullscreenViewport(a),
        { camera: b, depthRange: "reversed-zero-to-one" },
      ],
      "zero-to-one",
    );
    expect(v.count).toBe(2);
    for (const x of [-4, 4]) {
      expect(v.containsPoint(p.set(x, 0, -2))).toBe(true);
      expect(v.containsPoint(p.set(x, 0, -0.5))).toBe(false);
      expect(v.containsPoint(p.set(x, 0, -5.5))).toBe(false);
      expect(v.intersectsSphere(p.set(x, 0, -5.5), 0.51)).toBe(true);
      expect(v.intersectsBox(p.set(x, 0, -2), new Vector3(x + 1, 1, -1))).toBe(
        true,
      );
    }
    expect(v.containsPoint(p.set(0, 0, -2))).toBe(false);
    expect(v.intersectsSphere(p, 1)).toBe(false);
    expect(v.intersectsBox(p, new Vector3(1, 1, -1))).toBe(false);
    const first = v.getFrustum(0),
      second = v.getFrustum(1),
      clone = v.clone();
    v.setFromCameras([a]);
    expect(v.getFrustum(1)).toBe(second);
    expect(v.containsPoint(p.set(4, 0, -2))).toBe(false);
    expect(clone.containsPoint(p)).toBe(true);
    v.copy(clone);
    expect(v.getFrustum(0)).toBe(first);
    expect(v.getFrustum(1)).toBe(second);
    v.setFromCameras([]);
    expect(v.containsPoint(p)).toBe(false);
    v.setFromCameras([b, a]);
    expect(v.getFrustum(0)).toBe(first);
    expect(v.getFrustum(1)).toBe(second);
    expect(v.getFrustum(2)).toBeUndefined();
  });
  it("uses resolved object geometry and anchored sprite size, keeping unknown bounds in active views", () => {
    const union = new FrustumArray(),
      root = new Group();
    const mesh = new Renderable(boxGeometry(), new UnlitMaterial());
    root.transform.position.set(7, 0, -3);
    root.add(mesh);
    expect(union.intersectsObject(mesh)).toBe(false);
    union.setFromCameras([eye(0), eye(4)]);
    expect(union.intersectsObject(mesh)).toBe(false);
    mesh.transform.position.set(-3, 0, 0);
    expect(union.intersectsObject(mesh)).toBe(true);
    const sprite = new Sprite(
      new SpriteMaterial({
        texture: new Texture({ width: 1, height: 1, data: new Uint8Array(4) }),
      }),
      { width: 8, height: 1 },
    );
    root.add(sprite);
    sprite.setAnchor(1, 0.5);
    expect(union.intersectsSprite(sprite)).toBe(true);
    root.transform.position.set(30, 0, -3);
    expect(union.intersectsSprite(sprite)).toBe(false);
    const empty = new Renderable(
      new BufferGeometry({ positions: new Float32Array() }),
      new UnlitMaterial(),
    );
    expect(union.intersectsObject(empty)).toBe(true);
  });
});

it("uses an authored asymmetric projection, preserving its convention under per-view overrides", () => {
  const camera = eye(0);
  camera.updateProjectionMatrix("reversed-zero-to-one");
  // Shift the clip window two units in X while retaining its authored depth mapping.
  camera.projectionMatrix.elements[12] -= 2;
  const before = camera.projectionMatrix.clone(),
    p = new Vector3(2, 0, -2),
    f = new FrustumArray();
  for (const views of [
    [camera],
    [{ camera, depthRange: "zero-to-one" as const }],
    [{ camera, depthRange: "negative-one-to-one" as const }],
  ]) {
    f.setFromCameras(views);
    expect(f.containsPoint(p)).toBe(true);
    expect(f.containsPoint(new Vector3(0, 0, -2))).toBe(false);
    expect(f.containsPoint(new Vector3(2, 0, -0.75))).toBe(false);
    expect(camera.projectionDepthRange).toBe("reversed-zero-to-one");
    expect(camera.projectionMatrix.elements).toEqual(before.elements);
  }
});
