import { expect, it } from "vitest";
import * as T from "three";
import {
  OrthographicCamera,
  PerspectiveCamera,
  resolveWorldTransform,
} from "@fourjs/scene";
import { parseThreeObject, writeThreeObject } from "../src/index.ts";

/** fourJS stores lens angles in radians (§7a), so one degree round trip can move the last bits. */
function expectSameDegrees(actual, expected) {
  expect(Math.abs(actual - expected)).toBeLessThan(1e-9);
}

it("round-trips a fully authored perspective camera through r187 ObjectLoader in both directions", () => {
  const original = new T.PerspectiveCamera(63.5, 16 / 9, 0.05, 2400);
  original.name = "hero lens";
  original.zoom = 1.75;
  original.focus = 12.5;
  original.filmGauge = 70;
  original.filmOffset = 3.25;
  original.setViewOffset(32, 18, 7, 4, 11, 6);
  original.layers.set(3);
  original.up.set(0, 0, 1);
  original.position.set(4, -5, 6.5);
  original.rotation.set(0.3, 0.4, -0.2);
  original.updateMatrix();
  const authoredMatrix = original.matrix.elements.slice();
  const authoredView = { ...original.view };
  const json = original.toJSON();
  expect(json.object.view).toEqual({
    enabled: true,
    fullWidth: 32,
    fullHeight: 18,
    offsetX: 7,
    offsetY: 4,
    width: 11,
    height: 6,
  });

  const roundTripped = JSON.parse(JSON.stringify(json));
  const reference = new T.ObjectLoader().parse(roundTripped);
  const native = parseThreeObject(roundTripped);
  try {
    const camera = native.root;
    expect(camera).toBeInstanceOf(PerspectiveCamera);
    expect(camera instanceof OrthographicCamera).toBe(false);
    expect(camera.id).toBe(original.uuid);
    expect(camera.name).toBe("hero lens");
    expectSameDegrees((camera.fieldOfView * 180) / Math.PI, 63.5);
    expect(camera.aspect).toBe(32 / 18);
    expect(camera.near).toBe(0.05);
    expect(camera.far).toBe(2400);
    expect(camera.zoom).toBe(1.75);
    expect(camera.focus).toBe(12.5);
    expect(camera.filmGauge).toBe(70);
    expect(camera.filmOffset).toBe(3.25);
    expect(camera.view).toEqual(authoredView);
    expect(camera.layers).toBe(8);
    expect(camera.up.toArray()).toEqual([0, 0, 1]);
    expect(reference.name).toBe("hero lens");
    expect(reference.fov).toBe(63.5);
    expect(reference.aspect).toBe(32 / 18);
    expect(reference.near).toBe(0.05);
    expect(reference.far).toBe(2400);
    expect(reference.zoom).toBe(1.75);
    expect(reference.focus).toBe(12.5);
    expect(reference.filmGauge).toBe(70);
    expect(reference.filmOffset).toBe(3.25);
    expect(reference.view).toEqual(authoredView);
    expect(reference.layers.mask).toBe(8);
    expect(reference.up.toArray()).toEqual([0, 0, 1]);
    reference.updateProjectionMatrix();
    camera.transform.updateLocalMatrix();
    for (let i = 0; i < 16; i++) {
      expect(reference.projectionMatrix.elements[i]).toBeCloseTo(
        original.projectionMatrix.elements[i],
        6,
      );
      expect(camera.projectionMatrix.elements[i]).toBeCloseTo(
        original.projectionMatrix.elements[i],
        6,
      );
      expect(reference.matrix.elements[i]).toBe(authoredMatrix[i]);
      expect(camera.transform.localMatrix.elements[i]).toBeCloseTo(
        authoredMatrix[i],
        9,
      );
    }

    const written = writeThreeObject(camera);
    expect(written.object.type).toBe("PerspectiveCamera");
    expect(written.object.uuid).toBe(original.uuid);
    expect(written.object.userData).toEqual({ threeFocus: 12.5 });
    const rewritten = new T.ObjectLoader().parse(
      JSON.parse(JSON.stringify(written)),
    );
    expect(rewritten.type).toBe("PerspectiveCamera");
    expect(rewritten.isPerspectiveCamera).toBe(true);
    expectSameDegrees(rewritten.fov, 63.5);
    expect(rewritten.aspect).toBe(32 / 18);
    expect(rewritten.near).toBe(0.05);
    expect(rewritten.far).toBe(2400);
    expect(rewritten.zoom).toBe(1.75);
    expect(rewritten.focus).toBe(12.5);
    expect(rewritten.filmGauge).toBe(70);
    expect(rewritten.filmOffset).toBe(3.25);
    expect(rewritten.view).toEqual(authoredView);
    expect(rewritten.layers.mask).toBe(8);
    expect(rewritten.up.toArray()).toEqual([0, 0, 1]);
    rewritten.updateProjectionMatrix();
    for (let i = 0; i < 16; i++)
      expect(rewritten.projectionMatrix.elements[i]).toBeCloseTo(
        original.projectionMatrix.elements[i],
        6,
      );
  } finally {
    native.dispose();
  }
});

it("preserves a matrix-owned perspective camera and its layer mask bit for bit", () => {
  const original = new T.PerspectiveCamera(41, 0.75, 2, 60);
  original.zoom = 0.6;
  original.focus = 2.25;
  original.filmGauge = 16;
  original.filmOffset = -1.5;
  original.layers.set(1);
  original.layers.enable(4);
  original.matrixAutoUpdate = false;
  original.matrix
    .makeRotationFromEuler(new T.Euler(0.5, -0.25, 0.13))
    .setPosition(9, -8, 7.25);
  const authoredMatrix = original.matrix.toArray();
  const json = original.toJSON();
  expect(json.object.matrixAutoUpdate).toBe(false);

  const roundTripped = JSON.parse(JSON.stringify(json));
  const reference = new T.ObjectLoader().parse(roundTripped);
  const native = parseThreeObject(roundTripped);
  try {
    const camera = native.root;
    expect(camera.transform.matrixAutoUpdate).toBe(false);
    expect(reference.matrixAutoUpdate).toBe(false);
    expect(reference.matrix.toArray()).toEqual(authoredMatrix);
    expect(camera.transform.localMatrix.elements).toEqual(
      new Float64Array(authoredMatrix),
    );
    expect(camera.zoom).toBe(0.6);
    expect(camera.focus).toBe(2.25);
    expect(camera.filmGauge).toBe(16);
    expect(camera.filmOffset).toBe(-1.5);
    expect(camera.layers).toBe(18);
    expect(reference.layers.mask).toBe(18);
    expect(reference.view).toBeNull();
    expectSameDegrees((camera.fieldOfView * 180) / Math.PI, 41);

    const written = writeThreeObject(camera);
    expect(written.object.matrixAutoUpdate).toBe(false);
    const rewritten = new T.ObjectLoader().parse(
      JSON.parse(JSON.stringify(written)),
    );
    expect(rewritten.matrixAutoUpdate).toBe(false);
    expect(rewritten.matrix.toArray()).toEqual(authoredMatrix);
    expectSameDegrees(rewritten.fov, 41);
    expect(rewritten.aspect).toBe(0.75);
    expect(rewritten.zoom).toBe(0.6);
    expect(rewritten.focus).toBe(2.25);
    expect(rewritten.filmGauge).toBe(16);
    expect(rewritten.filmOffset).toBe(-1.5);
    expect(rewritten.layers.mask).toBe(18);
  } finally {
    native.dispose();
  }
});

it("round-trips an orthographic frustum with tile offsets and zoom in both directions", () => {
  const original = new T.OrthographicCamera(-7.5, 9.25, 4.5, -3.25, 0.02, 500);
  original.name = "plan view";
  original.zoom = 2.5;
  original.setViewOffset(64, 48, 12, 9, 20, 15);
  original.layers.set(7);
  original.up.set(0, 0, 1);
  original.position.set(-3, 2, 11);
  original.rotation.set(0.6, 0.2, 0.9);
  original.updateMatrix();
  const authoredMatrix = original.matrix.elements.slice();
  const authoredView = { ...original.view };

  const roundTripped = JSON.parse(JSON.stringify(original.toJSON()));
  expect(roundTripped.object.fov).toBeUndefined();
  const reference = new T.ObjectLoader().parse(roundTripped);
  const native = parseThreeObject(roundTripped);
  try {
    const camera = native.root;
    expect(camera).toBeInstanceOf(OrthographicCamera);
    expect(camera instanceof PerspectiveCamera).toBe(false);
    expect(reference.isPerspectiveCamera).toBeUndefined();
    expect(camera.name).toBe("plan view");
    expect(camera.left).toBe(-7.5);
    expect(camera.right).toBe(9.25);
    expect(camera.top).toBe(4.5);
    expect(camera.bottom).toBe(-3.25);
    expect(camera.near).toBe(0.02);
    expect(camera.far).toBe(500);
    expect(camera.zoom).toBe(2.5);
    expect(camera.view).toEqual(authoredView);
    expect(camera.layers).toBe(128);
    expect(camera.up.toArray()).toEqual([0, 0, 1]);
    reference.updateProjectionMatrix();
    camera.transform.updateLocalMatrix();
    for (let i = 0; i < 16; i++) {
      expect(reference.projectionMatrix.elements[i]).toBeCloseTo(
        original.projectionMatrix.elements[i],
        6,
      );
      expect(camera.projectionMatrix.elements[i]).toBeCloseTo(
        original.projectionMatrix.elements[i],
        6,
      );
      expect(reference.matrix.elements[i]).toBe(authoredMatrix[i]);
      expect(camera.transform.localMatrix.elements[i]).toBeCloseTo(
        authoredMatrix[i],
        9,
      );
    }

    const written = writeThreeObject(camera);
    expect(written.object.type).toBe("OrthographicCamera");
    expect(written.object.fov).toBeUndefined();
    expect(written.object.focus).toBeUndefined();
    const rewritten = new T.ObjectLoader().parse(
      JSON.parse(JSON.stringify(written)),
    );
    expect(rewritten.type).toBe("OrthographicCamera");
    expect(rewritten.isOrthographicCamera).toBe(true);
    expect(rewritten.isPerspectiveCamera).toBeUndefined();
    expect(rewritten.left).toBe(-7.5);
    expect(rewritten.right).toBe(9.25);
    expect(rewritten.top).toBe(4.5);
    expect(rewritten.bottom).toBe(-3.25);
    expect(rewritten.near).toBe(0.02);
    expect(rewritten.far).toBe(500);
    expect(rewritten.zoom).toBe(2.5);
    expect(rewritten.view).toEqual(authoredView);
    expect(rewritten.layers.mask).toBe(128);
    expect(rewritten.up.toArray()).toEqual([0, 0, 1]);
    rewritten.updateProjectionMatrix();
    for (let i = 0; i < 16; i++)
      expect(rewritten.projectionMatrix.elements[i]).toBeCloseTo(
        original.projectionMatrix.elements[i],
        6,
      );
  } finally {
    native.dispose();
  }
});

it("keeps a cleared view tile and the authored aspect instead of re-deriving the full image", () => {
  const original = new T.PerspectiveCamera(50, 1.25, 0.2, 80);
  original.setViewOffset(32, 18, 7, 4, 11, 6);
  original.aspect = 1.25;
  original.clearViewOffset();
  const json = original.toJSON();
  expect(json.object.aspect).toBe(1.25);
  expect(json.object.view).toEqual({
    enabled: false,
    fullWidth: 32,
    fullHeight: 18,
    offsetX: 7,
    offsetY: 4,
    width: 11,
    height: 6,
  });

  const roundTripped = JSON.parse(JSON.stringify(json));
  const reference = new T.ObjectLoader().parse(roundTripped);
  const native = parseThreeObject(roundTripped);
  try {
    const camera = native.root;
    const clearedView = {
      enabled: false,
      fullWidth: 32,
      fullHeight: 18,
      offsetX: 7,
      offsetY: 4,
      width: 11,
      height: 6,
    };
    // r187's loader assigns the serialized tile verbatim, so the authored
    // full-image aspect survives; the reader must not re-derive it from the
    // tile's fullWidth / fullHeight.
    expect(reference.aspect).toBe(1.25);
    expect(camera.aspect).toBe(1.25);
    expect(reference.view).toEqual(clearedView);
    expect(camera.view).toEqual(clearedView);
    reference.updateProjectionMatrix();
    const full = reference.projectionMatrix.elements.slice();
    for (let i = 0; i < 16; i++)
      expect(camera.projectionMatrix.elements[i]).toBeCloseTo(full[i], 6);

    // The retained tile still crops when re-enabled on both engines.
    reference.view.enabled = true;
    reference.updateProjectionMatrix();
    camera.view.enabled = true;
    camera.updateProjectionMatrix();
    const cropped = reference.projectionMatrix.elements.slice();
    expect(cropped[0]).not.toBe(full[0]);
    expect(cropped[5]).not.toBe(full[5]);
    for (let i = 0; i < 16; i++)
      expect(camera.projectionMatrix.elements[i]).toBeCloseTo(cropped[i], 6);
  } finally {
    native.dispose();
  }
});

it("imports a camera hierarchy, keeps fixed-matrix children and survives parent edits", () => {
  const root = new T.Group();
  root.pivot = new T.Vector3(2, -1, 0.5);
  root.position.set(3, -4, 5);
  root.scale.set(2, 0.75, 1.5);
  root.rotation.z = 0.4;
  const aimed = new T.PerspectiveCamera(70, 2, 1, 100);
  aimed.name = "chase";
  aimed.position.set(1, 2, 3);
  const plan = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 50);
  plan.name = "blueprint";
  plan.matrixAutoUpdate = false;
  plan.matrix
    .makeRotationFromEuler(new T.Euler(0.2, 0.5, -0.4))
    .setPosition(-1, 0, 4);
  root.add(aimed, plan);
  root.updateMatrixWorld(true);
  const authoredPlanMatrix = plan.matrix.toArray();
  const json = root.toJSON();
  expect(json.object.children[0].type).toBe("PerspectiveCamera");
  expect(json.object.children[1].type).toBe("OrthographicCamera");
  expect(json.object.children[1].fov).toBeUndefined();

  const roundTripped = JSON.parse(JSON.stringify(json));
  const reference = new T.ObjectLoader().parse(roundTripped);
  const native = parseThreeObject(roundTripped);
  try {
    const refPlan = reference.getObjectByName("blueprint");
    const nativePlan = native.root.children[1];
    expect(refPlan.isOrthographicCamera).toBe(true);
    expect(nativePlan).toBeInstanceOf(OrthographicCamera);
    expect(nativePlan instanceof PerspectiveCamera).toBe(false);
    expect(refPlan.matrix.toArray()).toEqual(authoredPlanMatrix);
    expect(nativePlan.transform.localMatrix.elements).toEqual(
      new Float64Array(authoredPlanMatrix),
    );

    // Two parent rotation edits must leave the authored pivot and the fixed
    // child matrix alone while both engines still agree on the child's world.
    for (const angle of [0.9, -0.55]) {
      root.rotation.z = angle;
      reference.rotation.z = angle;
      native.root.transform.rotation.set(
        0,
        0,
        Math.sin(angle / 2),
        Math.cos(angle / 2),
      );
      root.updateMatrixWorld(true);
      reference.updateMatrixWorld(true);
      native.root.transform.updateLocalMatrix();
      expect(refPlan.matrix.toArray()).toEqual(authoredPlanMatrix);
      expect(nativePlan.transform.localMatrix.elements).toEqual(
        new Float64Array(authoredPlanMatrix),
      );
      const world = resolveWorldTransform(nativePlan).elements;
      for (let i = 0; i < 16; i++)
        expect(world[i]).toBeCloseTo(refPlan.matrixWorld.elements[i], 9);
    }
    expect(reference.pivot.toArray()).toEqual([2, -1, 0.5]);
    expect(native.root.transform.pivot.toArray()).toEqual([2, -1, 0.5]);

    const written = writeThreeObject(native.root);
    expect(written.object.children[1].type).toBe("OrthographicCamera");
    expect(written.object.children[1].fov).toBeUndefined();
    const rewritten = new T.ObjectLoader().parse(
      JSON.parse(JSON.stringify(written)),
    );
    const rewrittenPlan = rewritten.getObjectByName("blueprint");
    expect(rewrittenPlan.isOrthographicCamera).toBe(true);
    expect(rewrittenPlan.matrixAutoUpdate).toBe(false);
    expect(rewrittenPlan.matrix.toArray()).toEqual(authoredPlanMatrix);
    expect(rewritten.children[0].pivot).toBeNull();
    expect(rewritten.pivot.toArray()).toEqual([2, -1, 0.5]);
    rewritten.updateMatrixWorld(true);
    for (let i = 0; i < 16; i++)
      expect(rewrittenPlan.matrixWorld.elements[i]).toBeCloseTo(
        refPlan.matrixWorld.elements[i],
        9,
      );
  } finally {
    native.dispose();
  }
});

it("rejects malformed camera records instead of substituting a Group", () => {
  expect(() =>
    parseThreeObject({
      object: {
        uuid: "short-matrix",
        type: "OrthographicCamera",
        matrix: [1, 2, 3],
      },
    }),
  ).toThrow();
  expect(() =>
    parseThreeObject({
      object: { uuid: "bad-view", type: "PerspectiveCamera", view: "bad" },
    }),
  ).toThrow();
  for (const zoom of [0, -2]) {
    let threw;
    try {
      parseThreeObject({
        object: { uuid: "zoom-" + zoom, type: "PerspectiveCamera", zoom },
      });
    } catch (error) {
      threw = error;
    }
    expect(threw).toBeInstanceOf(RangeError);
  }

  const healthy = parseThreeObject({
    object: { uuid: "defaults", type: "PerspectiveCamera" },
  });
  try {
    const camera = healthy.root;
    expect(camera).toBeInstanceOf(PerspectiveCamera);
    expect(camera.fieldOfView).toBeCloseTo((50 * Math.PI) / 180, 12);
    expect([
      camera.aspect,
      camera.near,
      camera.far,
      camera.zoom,
      camera.focus,
    ]).toEqual([1, 0.1, 2000, 1, 10]);
  } finally {
    healthy.dispose();
  }
  const ortho = parseThreeObject({
    object: { uuid: "ortho-defaults", type: "OrthographicCamera" },
  });
  try {
    const lens = ortho.root;
    expect(lens).toBeInstanceOf(OrthographicCamera);
    expect(lens instanceof PerspectiveCamera).toBe(false);
    expect([
      lens.left,
      lens.right,
      lens.top,
      lens.bottom,
      lens.near,
      lens.far,
    ]).toEqual([-1, 1, 1, -1, 0.1, 2000]);
  } finally {
    ortho.dispose();
  }
});
