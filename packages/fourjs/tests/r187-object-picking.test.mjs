import { it, expect } from "vitest";
import { MorphWeights } from "@fourjs/scene";
import { Vector2, Vector3 } from "@fourjs/math";
import {
  parseThreeObject,
  SceneRaycaster,
  cloneSceneNode,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function compare(actual, expected) {
  expect(actual.length).toBeGreaterThan(0);
  expect(actual).toHaveLength(expected.length);
  actual.forEach((hit, i) => {
    const ref = expected[i];
    expect(hit.distance).toBeCloseTo(ref.distance, 5);
    hit.point
      .toArray()
      .forEach((v, j) => expect(v).toBeCloseTo(ref.point[j], 5));
    expect(hit.instanceId).toBe(ref.instanceId);
    expect(hit.batchId).toBe(ref.batchId);
    expect(hit.index).toBe(ref.index);
  });
}

it("picks copied billboard, point, line and mesh nodes individually and in global distance order", () => {
  // Children: camera, plane mesh, line, points and sprite. The r187 hits are
  // for copies made before the source sprite's center moved.
  const { document, hits: expected, ordered } = reference("objects");
  const [eyeId, ...ids] = document.object.children.map((child) => child.uuid);
  const asset = parseThreeObject(document);
  const originals = ids.map((id) => asset.nodes.get(id));
  const clones = originals.map((n) => cloneSceneNode(n));
  try {
    clones.forEach((n, i) => {
      expect(n.position.toArray()).toEqual([0, 0, i / 2]);
      expect(n.material).toBe(originals[i].material);
    });
    expect(clones[2].source).toBe(originals[2].source);
    expect(clones[2].geometry).not.toBe(originals[2].geometry);
    expect(clones[3].geometry).not.toBe(originals[3].geometry);
    originals[3].setAnchor(0.1, 0.1);
    expect(clones[3].anchor.toArray()).toEqual([0.4, 0.65]);
    const nq = new SceneRaycaster().setFromCamera(
      new Vector2(0.02, 0.01),
      asset.nodes.get(eyeId),
    );
    clones.forEach((n, i) => compare(nq.intersectObject(n), expected[i]));
    compare(nq.intersectObjects(clones, false), ordered);
  } finally {
    clones[2].dispose();
    clones[3].dispose();
    asset.dispose();
  }
});

it("rebuilds named morph weights for each primitive and evaluates the mixed vertex", () => {
  // Children: mesh, line and points sharing one geometry with a named target.
  const { document, weights, names, vertices } = reference("morphs");
  const ids = document.object.children.map((child) => child.uuid);
  const asset = parseThreeObject(document);
  try {
    for (const [i, id] of ids.entries()) {
      const targets = asset.nodes.get(id).getComponent(MorphWeights);
      expect(Array.from(targets.weights)).toEqual(weights[i]);
      expect(targets.targetNames).toEqual(names[i]);
    }
    const native = asset.nodes.get(ids[0]);
    native.morphTargetWeights[0] = 0.25;
    const mixed = native.updateCpuGeometry(undefined, undefined, true);
    for (let i = 0; i < 3; i++) {
      expect(Array.from(mixed.positions.slice(3 * i, 3 * i + 3))).toEqual(
        vertices[i],
      );
    }
  } finally {
    asset.dispose();
  }
});

it("preserves level distances on copy and picks the active mesh as the camera moves", () => {
  const { document, views, removed, remaining } = reference("levels");
  const [eyeId, levelsId] = document.object.children.map((child) => child.uuid);
  const asset = parseThreeObject(document);
  try {
    const original = asset.nodes.get(levelsId);
    const native = cloneSceneNode(original);
    const camera = asset.nodes.get(eyeId);
    for (const { d, level, name, hits } of views) {
      camera.position.set(0, 0, d);
      native.update(camera);
      expect(native.getCurrentLevel()).toBe(level);
      expect(native.levelAtDistance(d).name).toBe(name);
      compare(
        new SceneRaycaster()
          .set(new Vector3(0.1, 0.2, d), new Vector3(0, 0, -1))
          .intersectObject(native, false),
        hits,
      );
    }
    expect([2, 2, 5].map((d) => native.removeLevel(d))).toEqual(removed);
    expect(native.levels.map((l) => l.distance)).toEqual(remaining);
    expect(original.levels).toHaveLength(3);
  } finally {
    asset.dispose();
  }
});
