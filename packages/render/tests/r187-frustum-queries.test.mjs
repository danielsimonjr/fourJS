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
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("compares independent frustum copies and world-space culling for both eyes with recorded r187", () => {
  const cameras = [];
  for (const x of [-4, 4]) {
    const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 1,
      far: 5,
    });
    camera.position.x = x;
    cameras.push(camera);
  }
  const native = new FrustumArray();
  native.setFromCameras(cameras);
  const saved = native.clone();
  native.setFromCameras([]);
  expect(native.containsPoint(new Vector3(4, 0, -3))).toBe(false);
  native.copy(saved);
  const single = new FrustumArray().setFromCameras([cameras[0]]);
  const geometry = boxGeometry(),
    material = new UnlitMaterial(),
    mesh = new Mesh(geometry, material);
  const texture = new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  const spriteMaterial = new SpriteMaterial({ texture });
  const sprite = new Sprite(spriteMaterial, { width: 1, height: 1 });
  const positions = Float32Array.of(-0.5, 0, 0, 0.5, 0, 0);
  const lineGeometry = new BufferGeometry({ positions, mode: "lines" });
  const pointsGeometry = new BufferGeometry({ positions, mode: "points" });
  const line = new Mesh(lineGeometry, material),
    cloud = new Mesh(pointsGeometry, material);
  try {
    for (const x of [-8, -4, -2.25, 0, 3.5, 4, 9]) {
      const expected = reference(`position ${x}`);
      const p = new Vector3(x, 0, -3);
      const sphere = new Sphere(p, 0.8),
        box = sphere.getBoundingBox(new Box3());
      for (const node of [mesh, sprite, line, cloud]) node.position.copy(p);
      expect({
        point: native.containsPoint(p),
        eyes: [0, 1].map((i) => native.getFrustum(i).containsPoint(p)),
        sphere: native.intersectsSphere(sphere.center, sphere.radius),
        box: native.intersectsBox(box.min, box.max),
        leftMesh: single.intersectsObject(mesh),
        leftSprite: single.intersectsSprite(sprite),
        mesh: native.intersectsObject(mesh),
        sprite: native.intersectsSprite(sprite),
        line: native.intersectsObject(line),
        points: native.intersectsObject(cloud),
      }).toEqual(expected);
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
    ])
      item.dispose();
  }
});

it("expands existing bounds by transformed descendants like recorded r187 in cached and precise modes", () => {
  const positions = Float32Array.of(0, 2, 0, -1, 0, 0, 1, 0, 0);
  const geometry = new BufferGeometry({ positions }),
    material = new UnlitMaterial();
  const mesh = new Mesh(geometry, material);
  mesh.position.set(4, 3, 2);
  mesh.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.7);
  try {
    for (const precise of [false, true]) {
      const box = new Box3().expandByPoint(new Vector3(-3, 0, -4));
      const expected = reference(`bounds with precise ${precise}`);
      expandBoxByObject(box, mesh, precise);
      for (const corner of ["min", "max"])
        for (const axis of ["x", "y", "z"])
          expect(box[corner][axis]).toBeCloseTo(expected[corner][axis], 10);
    }
  } finally {
    geometry.dispose();
    material.dispose();
  }
});
