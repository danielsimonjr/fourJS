import * as T from "three";
import { expect, it } from "vitest";
import { Box3, Sphere, Vector3 } from "@fourjs/math";
import { OrthographicCamera } from "@fourjs/scene";
import { BufferGeometry, boxGeometry } from "@fourjs/geometry";
import { SpriteMaterial, UnlitMaterial } from "@fourjs/materials";
import {
  FrustumArray,
  Mesh,
  Sprite,
  Texture,
  expandBoxByObject,
} from "../src/index.js";

it("compares independent frustum copies and world-space culling for both eyes", () => {
  const cameras = [],
    eyes = new T.ArrayCamera();
  for (const x of [-4, 4]) {
    const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 1,
      far: 5,
    });
    const eye = new T.OrthographicCamera(-1, 1, 1, -1, 1, 5);
    camera.position.x = x;
    eye.position.x = x;
    eye.updateMatrixWorld();
    cameras.push(camera);
    eyes.cameras.push(eye);
  }
  const native = new FrustumArray(),
    ref = new T.FrustumArray();
  native.setFromCameras(cameras);
  ref.setFromArrayCamera(eyes);
  const saved = native.clone(),
    snapshot = ref.clone();
  native.setFromCameras([]);
  ref.setFromArrayCamera(new T.ArrayCamera());
  expect(native.containsPoint(new Vector3(4, 0, -3))).toBe(
    ref.containsPoint(new T.Vector3(4, 0, -3)),
  );
  native.copy(saved);
  ref.copy(snapshot);
  const left = new T.Frustum();
  left.copy(ref.getFrustum(0));
  const single = new FrustumArray().setFromCameras([cameras[0]]);
  const geometry = boxGeometry(),
    material = new UnlitMaterial(),
    mesh = new Mesh(geometry, material);
  const object = new T.Mesh(new T.BoxGeometry());
  const texture = new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  const spriteMaterial = new SpriteMaterial({ texture });
  const sprite = new Sprite(spriteMaterial, { width: 1, height: 1 }),
    billboard = new T.Sprite();
  const positions = Float32Array.of(-0.5, 0, 0, 0.5, 0, 0);
  const lineGeometry = new BufferGeometry({ positions, mode: "lines" });
  const pointsGeometry = new BufferGeometry({ positions, mode: "points" });
  const line = new Mesh(lineGeometry, material),
    cloud = new Mesh(pointsGeometry, material);
  const vertices = new T.BufferGeometry().setAttribute(
    "position",
    new T.BufferAttribute(positions, 3),
  );
  const segment = new T.Line(vertices),
    points = new T.Points(vertices);
  try {
    for (const x of [-8, -4, -2.25, 0, 3.5, 4, 9]) {
      const p = new Vector3(x, 0, -3),
        q = new T.Vector3(x, 0, -3);
      expect(native.containsPoint(p)).toBe(ref.containsPoint(q));
      for (const i of [0, 1])
        expect(native.getFrustum(i).containsPoint(p)).toBe(
          ref.getFrustum(i).containsPoint(q),
        );
      const sphere = new Sphere(p, 0.8),
        other = new T.Sphere(q, 0.8);
      expect(native.intersectsSphere(sphere.center, sphere.radius)).toBe(
        ref.intersectsSphere(other),
      );
      const box = sphere.getBoundingBox(new Box3()),
        bounds = other.getBoundingBox(new T.Box3());
      expect(native.intersectsBox(box.min, box.max)).toBe(
        ref.intersectsBox(bounds),
      );
      for (const node of [mesh, sprite, line, cloud]) node.position.copy(p);
      for (const obj of [object, billboard, segment, points]) {
        obj.position.copy(q);
        obj.updateMatrixWorld();
      }
      expect(single.intersectsObject(mesh)).toBe(left.intersectsObject(object));
      expect(single.intersectsSprite(sprite)).toBe(
        left.intersectsSprite(billboard),
      );
      expect(native.intersectsObject(mesh)).toBe(ref.intersectsObject(object));
      expect(native.intersectsSprite(sprite)).toBe(
        ref.intersectsSprite(billboard),
      );
      expect(native.intersectsObject(mesh)).toBe(object.intersectsFrustum(ref));
      expect(native.intersectsSprite(sprite)).toBe(
        billboard.intersectsFrustum(ref),
      );
      expect(native.intersectsObject(line)).toBe(
        segment.intersectsFrustum(ref),
      );
      expect(native.intersectsObject(cloud)).toBe(
        points.intersectsFrustum(ref),
      );
    }
  } finally {
    for (const item of [
      geometry,
      material,
      sprite,
      spriteMaterial,
      texture,
      lineGeometry,
      pointsGeometry,
      vertices,
      object.geometry,
      object.material,
      billboard.material,
      segment.material,
      points.material,
    ])
      item.dispose();
  }
});

it("expands existing bounds by transformed descendants in cached and precise modes", () => {
  const positions = Float32Array.of(0, 2, 0, -1, 0, 0, 1, 0, 0);
  const geometry = new BufferGeometry({ positions }),
    material = new UnlitMaterial();
  const mesh = new Mesh(geometry, material);
  const reference = new T.Mesh(
    new T.BufferGeometry().setAttribute(
      "position",
      new T.BufferAttribute(positions, 3),
    ),
  );
  mesh.position.set(4, 3, 2);
  reference.position.set(4, 3, 2);
  mesh.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.7);
  reference.rotation.z = 0.7;
  try {
    for (const precise of [false, true]) {
      const box = new Box3().expandByPoint(new Vector3(-3, 0, -4));
      const ref = new T.Box3();
      ref.expandByPoint(new T.Vector3(-3, 0, -4));
      expandBoxByObject(box, mesh, precise);
      ref.expandByObject(reference, precise);
      for (const corner of ["min", "max"])
        for (const axis of ["x", "y", "z"])
          expect(box[corner][axis]).toBeCloseTo(ref[corner][axis], 10);
    }
  } finally {
    geometry.dispose();
    material.dispose();
    reference.geometry.dispose();
    reference.material.dispose();
  }
});
