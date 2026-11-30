import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, Renderable } from "@fourjs/render";
import { Group, MorphWeights } from "@fourjs/scene";
import { expect, it } from "vitest";
import { reduceSceneVertices } from "../src/reduce-scene-vertices.js";

it("reduces visible posed positions once per vertex and resolves ancestors", () => {
  const parent = new Group(),
    root = new Group(),
    hidden = new Group();
  const geometry = new BufferGeometry({
    positions: Float32Array.of(1, 0, 0, 3, 0, 0, 5, 0, 0),
    positions1: Float32Array.of(3, 0, 0, 5, 0, 0, 7, 0, 0),
    indices: Uint16Array.of(0, 1, 1),
  });
  const mat = new UnlitMaterial(),
    mesh = new Mesh(geometry, mat);
  parent.position.set(10, 0, 0);
  parent.add(root);
  root.add(hidden, mesh, new Renderable(geometry, mat));
  hidden.visible = false;
  hidden.add(new Mesh(geometry, mat));
  mesh.addComponent(new MorphWeights(1));
  mesh.morphTargetWeights![0] = 0.5;
  expect(
    reduceSceneVertices(
      root,
      (out, p, node, i) => [...out, [node === mesh, i, p.x]],
      [] as unknown[][],
    ),
  ).toEqual([
    [true, 0, 12],
    [true, 1, 14],
    [true, 2, 16],
    [false, 0, 11],
    [false, 1, 13],
    [false, 2, 15],
  ]);
  root.visible = false;
  expect(reduceSceneVertices(root, () => 0, 42)).toBe(42);
});

it("visits each instance of shared geometry with its own world transform", () => {
  const geometry = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
  });
  const material = new UnlitMaterial(),
    root = new Group();
  for (const translation of [2, 5]) {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(translation, 0, 0);
    root.add(mesh);
  }
  expect(
    reduceSceneVertices<number[]>(
      root,
      (xs, p) => {
        xs.push(p.x);
        return xs;
      },
      [],
    ),
  ).toEqual([2, 3, 2, 5, 6, 5]);
});
