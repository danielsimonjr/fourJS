import { expect, it } from "vitest";
import * as T from "three";
import {
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  resolveWorldTransform,
} from "@fourjs/scene";
import { parseThreeObject, writeThreeObject } from "../src/index.ts";

/** fourJS stores lens angles in radians (§7a), so one degree round trip can move the last bits. */
function expectSameDegrees(actual, expected) {
  expect(Math.abs(actual - expected)).toBeLessThan(1e-9);
}

/**
 * Helpers for the adversarial rows (#1383a). Where fourJS and r187 can
 * disagree, the row compares the two engines instead of asserting a
 * fourJS-only expectation.
 */
function load(object) {
  return { metadata: { version: 4.7, type: "Object" }, object };
}

function projection(json) {
  const reference = new T.ObjectLoader().parse(
    JSON.parse(JSON.stringify(json)),
  );
  reference.updateProjectionMatrix();
  const native = parseThreeObject(JSON.parse(JSON.stringify(json)));
  native.root.updateProjectionMatrix();
  return { reference, native };
}

function expectMatrixClose(actual, expected, digits = 9) {
  for (let i = 0; i < 16; i++)
    expect(actual[i]).toBeCloseTo(expected[i], digits);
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

it("keeps the authored aspect for an enabled tile that disagrees with its full image", () => {
  // r187's ObjectLoader assigns `view` verbatim, so an aspect authored after
  // setViewOffset survives. Reading the tile through setViewOffset instead
  // re-derives aspect = fullWidth / fullHeight and silently changes the lens.
  const original = new T.PerspectiveCamera(41, 1.7, 0.05, 300);
  original.setViewOffset(40, 30, 10, 6, 20, 15);
  original.aspect = 0.75;
  original.updateProjectionMatrix();
  const json = JSON.parse(JSON.stringify(original.toJSON()));
  expect(json.object.aspect).toBe(0.75);

  const { reference, native } = projection(json);
  try {
    expect(reference.aspect).toBe(0.75);
    expect(native.root.aspect).toBe(0.75);
    expect(native.root.view).toEqual({ ...original.view });
    expectMatrixClose(
      Array.from(native.root.projectionMatrix.elements),
      Array.from(reference.projectionMatrix.elements),
    );

    // The same record written back must not drift the aspect either.
    const written = writeThreeObject(native.root);
    expect(written.object.aspect).toBe(0.75);
    expect(written.object.view).toEqual({ ...original.view });
    const reloaded = new T.ObjectLoader().parse(
      JSON.parse(JSON.stringify(written)),
    );
    reloaded.updateProjectionMatrix();
    expect(reloaded.aspect).toBe(0.75);
    expectMatrixClose(
      Array.from(reloaded.projectionMatrix.elements),
      Array.from(original.projectionMatrix.elements),
    );
  } finally {
    native.dispose();
  }
});

it("reads a view record without `enabled` as disabled, matching r187", () => {
  // A tile whose `enabled` field is absent is not an enabled tile: r187's
  // ObjectLoader copies `data.view` with Object.assign and
  // `updateProjectionMatrix` tests `this.view.enabled` for truthiness, so the
  // projection stays uncropped. The reader must not coerce a missing `enabled`
  // to `true` (`tile.enabled !== false`).
  const tile = {
    fullWidth: 32,
    fullHeight: 18,
    offsetX: 16,
    offsetY: 9,
    width: 16,
    height: 9,
  };
  const json = load({
    uuid: "view-without-enabled",
    type: "PerspectiveCamera",
    fov: 50,
    aspect: 1,
    near: 0.1,
    far: 100,
    view: tile,
  });

  const { reference, native } = projection(json);
  try {
    // r187: truthiness of the missing flag leaves the full frustum.
    expect(reference.view.enabled).toBeUndefined();
    expect(reference.projectionMatrix.elements[0]).toBeCloseTo(
      new T.PerspectiveCamera(50, 1, 0.1, 100).projectionMatrix.elements[0],
      12,
    );
    expect(native.root.projectionMatrix.elements[0]).toBeCloseTo(
      reference.projectionMatrix.elements[0],
      12,
    );

    const written = writeThreeObject(native.root);
    expect(written.object.view.enabled).toBeUndefined();
  } finally {
    native.dispose();
  }
});

it("matches r187 for an empty view record and rejects enabled partial tiles", () => {
  // r187 assigns `view` verbatim and only crops when `enabled` is truthy, so an
  // empty tile leaves a finite full-frustum projection. Enabled tiles with
  // missing or non-positive dimensions must not reach updateProjectionMatrix
  // with values that divide into NaN (setViewOffset threw the same cases).
  for (const type of ["PerspectiveCamera", "OrthographicCamera"]) {
    const empty = load({ uuid: "empty-view", type, view: {} });
    const { reference, native } = projection(empty);
    try {
      expect(reference.view.enabled).toBeUndefined();
      expect(native.root.view.enabled).toBeUndefined();
      expectMatrixClose(
        Array.from(native.root.projectionMatrix.elements),
        Array.from(reference.projectionMatrix.elements),
      );
    } finally {
      native.dispose();
    }
    for (const view of [
      { enabled: true },
      { enabled: true, fullWidth: 32, fullHeight: 18 },
      { enabled: true, fullWidth: 0, fullHeight: 18, width: 32, height: 9 },
    ]) {
      const json = load({ uuid: "partial-view", type, view });
      expect(
        () => parseThreeObject(JSON.parse(JSON.stringify(json))),
        `${type} view ${JSON.stringify(view)}`,
      ).toThrow();
    }
  }
});

it("keeps a scaled parent out of the camera view matrix exactly as r187 does", () => {
  // r187's Camera.updateMatrixWorld decomposes matrixWorld and drops the scale
  // before inverting. A camera parented under a non-uniform scale is the case
  // the projection-only rows cannot see.
  const root = new T.Group();
  root.name = "root";
  root.position.set(1, 2, 3);
  root.rotation.z = 0.3;
  root.scale.set(2, 3, 4);
  const camera = new T.PerspectiveCamera(60, 1.5, 0.1, 500);
  camera.name = "scaled-child";
  camera.position.set(-1, 3, 2);
  camera.rotation.x = -0.4;
  root.add(camera);
  root.updateMatrixWorld(true);

  const json = JSON.parse(JSON.stringify(root.toJSON()));
  const reference = new T.ObjectLoader().parse(json);
  reference.updateMatrixWorld(true);
  const native = parseThreeObject(json);
  try {
    native.root.transform.updateLocalMatrix();
    const referenceCamera = reference.getObjectByName("scaled-child");
    const nativeCamera = native.nodes.get(camera.uuid);

    // A sheared (rotated × non-uniformly scaled) hierarchy is the harder case:
    // the world matrix carries shear, and both engines still have to agree.
    expectMatrixClose(
      Array.from(resolveWorldTransform(nativeCamera).elements),
      Array.from(referenceCamera.matrixWorld.elements),
    );
    nativeCamera.updateViewMatrix();
    expectMatrixClose(
      Array.from(nativeCamera.viewMatrix.elements),
      Array.from(referenceCamera.matrixWorldInverse.elements),
    );
    // The scale must be stripped, not merely inverted.
    expect(nativeCamera.viewMatrix.elements[0]).not.toBeCloseTo(
      resolveWorldTransform(nativeCamera).elements[0],
      6,
    );
  } finally {
    native.dispose();
  }
});

it("keeps layer bit 31 and an all-layers mask intact through the writer", () => {
  // Bit 31 is the one bit a 32-bit signed intermediate would turn into a
  // negative mask; `layers.set(31)` is the r187 way to select it.
  for (const layer of [31, 0]) {
    const camera = new T.PerspectiveCamera(50, 1, 0.1, 100);
    camera.layers.set(layer);
    const json = JSON.parse(JSON.stringify(camera.toJSON()));
    expect(json.object.layers).toBe((1 << layer) >>> 0);

    const native = parseThreeObject(json);
    try {
      expect(native.root.layers).toBe((1 << layer) >>> 0);
      const written = writeThreeObject(native.root);
      expect(written.object.layers).toBe((1 << layer) >>> 0);
      const reloaded = new T.ObjectLoader().parse(
        JSON.parse(JSON.stringify(written)),
      );
      expect(reloaded.layers.mask).toBe((1 << layer) >>> 0);
    } finally {
      native.dispose();
    }
  }

  const all = new T.PerspectiveCamera(50, 1, 0.1, 100);
  all.layers.enableAll();
  const native = parseThreeObject(JSON.parse(JSON.stringify(all.toJSON())));
  try {
    const written = writeThreeObject(native.root);
    expect(written.object.layers).toBe(0xffffffff);
    expect(
      new T.ObjectLoader().parse(JSON.parse(JSON.stringify(written))).layers
        .mask,
    ).toBe(0xffffffff);
  } finally {
    native.dispose();
  }
});

it("matches r187 projection for a tile that runs past the full image", () => {
  // Offsets larger than the full image are legal: r187 does no clamping, so
  // the crop can start outside the frame. A clipper added to the reader would
  // keep the same `view` record but project differently.
  const camera = new T.OrthographicCamera(-8, 12, 7, -5, 0.02, 400);
  camera.zoom = 1.4;
  camera.setViewOffset(20, 10, 18, 8, 6, 4);
  camera.updateProjectionMatrix();
  const json = JSON.parse(JSON.stringify(camera.toJSON()));

  const { reference, native } = projection(json);
  try {
    expect(native.root.view).toEqual({ ...camera.view });
    expectMatrixClose(
      Array.from(native.root.projectionMatrix.elements),
      Array.from(reference.projectionMatrix.elements),
    );
  } finally {
    native.dispose();
  }
});

it("matches r187 when a disabled tile is re-enabled after loading", () => {
  // `clearViewOffset` keeps the tile so a viewer can restore the tile later.
  // Both engines must crop identically from the retained record, otherwise the
  // retained tile is only decorative.
  const camera = new T.PerspectiveCamera(58, 1.1, 0.15, 260);
  camera.setViewOffset(48, 32, 12, 8, 24, 16);
  camera.aspect = 0.9;
  camera.clearViewOffset();
  const json = JSON.parse(JSON.stringify(camera.toJSON()));

  const { reference, native } = projection(json);
  try {
    expectMatrixClose(
      Array.from(native.root.projectionMatrix.elements),
      Array.from(reference.projectionMatrix.elements),
    );
    reference.view.enabled = true;
    native.root.view.enabled = true;
    reference.updateProjectionMatrix();
    native.root.updateProjectionMatrix();
    expect(native.root.aspect).toBe(reference.aspect);
    expectMatrixClose(
      Array.from(native.root.projectionMatrix.elements),
      Array.from(reference.projectionMatrix.elements),
    );
  } finally {
    native.dispose();
  }
});

it("survives a hierarchy of fixed-matrix containers above a camera", () => {
  // Two levels of matrix-owned containers with non-orthogonal bases exercise
  // the writer's local-matrix path, which the single-level row does not reach.
  const outer = new T.Group();
  outer.matrixAutoUpdate = false;
  outer.matrix.makeRotationY(0.9).setPosition(4, 0, -2);
  const inner = new T.Group();
  inner.matrixAutoUpdate = false;
  inner.matrix
    .makeRotationZ(-1.1)
    .scale(new T.Vector3(1.5, 2.5, 0.75))
    .setPosition(-1, 2, 0);
  const camera = new T.OrthographicCamera(-3, 3, 2, -2, 0.1, 90);
  camera.matrixAutoUpdate = false;
  camera.matrix.makeRotationX(0.33).setPosition(1, -1, 2);
  inner.add(camera);
  outer.add(inner);
  outer.updateMatrixWorld(true);

  const json = JSON.parse(JSON.stringify(outer.toJSON()));
  const reference = new T.ObjectLoader().parse(json);
  reference.updateMatrixWorld(true);
  const native = parseThreeObject(json);
  try {
    native.root.transform.updateLocalMatrix();
    const referenceCamera = reference.children[0].children[0];
    const nativeCamera = native.root.children[0].children[0];
    expectMatrixClose(
      Array.from(nativeCamera.transform.localMatrix.elements),
      Array.from(referenceCamera.matrix.elements),
    );
    expectMatrixClose(
      Array.from(resolveWorldTransform(nativeCamera).elements),
      Array.from(referenceCamera.matrixWorld.elements),
    );

    const written = writeThreeObject(native.root);
    expect(written.object.children[0].children[0].matrix).toEqual(
      Array.from(referenceCamera.matrix.elements),
    );
  } finally {
    native.dispose();
  }
});

it("accepts a native camera whose lens fields are written from radians", () => {
  // The fourJS-side source of truth is radians; the written record must land
  // on the same projection r187 computes from the same degrees.
  const camera = new PerspectiveCamera({
    fieldOfView: (37.5 * Math.PI) / 180,
    aspect: 2.25,
    near: 0.25,
    far: 640,
    zoom: 1.6,
    focus: 8.5,
    filmGauge: 42,
    filmOffset: -2.75,
  });
  camera.setViewOffset(48, 27, 12, 6, 24, 13.5);
  camera.aspect = 1.5;
  camera.updateProjectionMatrix();

  const written = writeThreeObject(camera);
  expect(written.object.fov).toBeCloseTo(37.5, 12);
  expect(written.object.aspect).toBe(1.5);
  const reloaded = new T.ObjectLoader().parse(
    JSON.parse(JSON.stringify(written)),
  );
  reloaded.updateProjectionMatrix();
  camera.transform.updateLocalMatrix();
  expectMatrixClose(
    Array.from(reloaded.projectionMatrix.elements),
    Array.from(camera.projectionMatrix.elements),
  );
  expect(reloaded.view).toEqual({ ...camera.view });
  expect(reloaded.layers.mask).toBe(0xffffffff);
});

it("keeps the fov window inside one double rounding step of a degree", () => {
  // A 1e-9-degree window is far looser than the actual error (the measured
  // worst case is just over one ulp), so this row states the real bound and
  // would still pass if the tolerance were tightened by six orders of
  // magnitude.
  for (let degrees = 1; degrees < 180; degrees += 7) {
    const authored = degrees + 0.123456789;
    const camera = new T.PerspectiveCamera(authored, 1, 0.1, 100);
    const native = parseThreeObject(
      JSON.parse(JSON.stringify(camera.toJSON())),
    );
    try {
      const readBack = (native.root.fieldOfView * 180) / Math.PI;
      const ulp = Math.abs(authored) * Number.EPSILON;
      expect(Math.abs(readBack - authored)).toBeLessThan(2 * ulp);
    } finally {
      native.dispose();
    }
  }
});

it("rejects a lens angle that is a string, NaN, or non-finite", () => {
  // The `value()` guard is the only thing standing between a corrupt record and
  // a camera, so each rejected shape gets its own row rather than one "throws".
  // NaN and Infinity are passed straight through: JSON has no literal for them,
  // so a caller parsing an in-memory record is the path that reaches the guard.
  for (const field of ["fov", "aspect", "near", "far", "zoom", "focus"]) {
    for (const bad of ["50", "1e3"]) {
      const json = JSON.parse(
        JSON.stringify(
          load({
            uuid: "bad-" + field,
            type: "PerspectiveCamera",
            [field]: bad,
          }),
        ),
      );
      expect(() => parseThreeObject(json), `${field} = ${bad}`).toThrow(
        RangeError,
      );
    }
    for (const bad of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      const json = load({
        uuid: "bad-" + field,
        type: "PerspectiveCamera",
        [field]: bad,
      });
      expect(() => parseThreeObject(json), `${field} = ${String(bad)}`).toThrow(
        RangeError,
      );
    }
  }
});

it("rejects a non-finite orthographic bound instead of writing null", () => {
  // threeCameraLens must refuse non-finite bounds so JSON.stringify cannot emit
  // null into left/right/top/bottom/near. r187's ObjectLoader would then
  // construct OrthographicCamera(null, ...) and the projection would be
  // non-finite — a silently corrupt record leaving the engine.
  for (const key of ["left", "right", "top", "bottom", "near"]) {
    const camera = new OrthographicCamera({ [key]: Number.NaN });
    expect(() => writeThreeObject(camera), `ortho ${key} = NaN`).toThrow(
      RangeError,
    );
  }
});

it("writes r187 default focus and far, and refuses Infinity far", () => {
  // r187's constructor default focus is 10 and far is 2000; both are finite
  // and must survive writeThreeObject. Infinity far is legal on a live r187
  // camera but JSON.stringify would emit null, so the writer throws instead.
  const original = new T.PerspectiveCamera();
  expect(original.focus).toBe(10);
  expect(original.far).toBe(2000);
  const json = JSON.parse(JSON.stringify(original.toJSON()));
  expect(json.object.focus).toBe(10);
  expect(json.object.far).toBe(2000);
  const native = parseThreeObject(json);
  try {
    expect(native.root.focus).toBe(10);
    expect(native.root.far).toBe(2000);
    const written = writeThreeObject(native.root);
    expect(written.object.focus).toBe(10);
    expect(written.object.far).toBe(2000);
    expect(written.object.filmOffset).toBe(0);
    const reloaded = new T.ObjectLoader().parse(
      JSON.parse(JSON.stringify(written)),
    );
    expect(reloaded.focus).toBe(10);
    expect(reloaded.far).toBe(2000);
  } finally {
    native.dispose();
  }
  expect(() =>
    writeThreeObject(new PerspectiveCamera({ far: Number.POSITIVE_INFINITY })),
  ).toThrow(RangeError);
  expect(() =>
    writeThreeObject(new PerspectiveCamera({ zoom: Number.NaN })),
  ).toThrow(RangeError);
  expect(() =>
    writeThreeObject(new PerspectiveCamera({ filmGauge: Number.NaN })),
  ).toThrow(RangeError);
});

it("keeps a fixed-matrix camera's shear out of the writer's decomposition", () => {
  // The writer emits `matrix` from the composed local matrix, so an authored
  // shear has to survive verbatim; a decompose/recompose would drop it.
  const camera = new T.PerspectiveCamera(50, 1, 0.1, 100);
  camera.matrixAutoUpdate = false;
  camera.matrix.set(1, 0.5, 0, 3, 0.25, 1, 0, -2, 0, 0, 1, 7, 0, 0, 0, 1);
  const json = JSON.parse(JSON.stringify(camera.toJSON()));
  const native = parseThreeObject(json);
  try {
    expect(Array.from(native.root.transform.localMatrix.elements)).toEqual(
      Array.from(camera.matrix.elements),
    );
    const written = writeThreeObject(native.root);
    expect(written.object.matrix).toEqual(Array.from(camera.matrix.elements));
    expect(written.object.matrixAutoUpdate).toBe(false);
    const reloaded = new T.ObjectLoader().parse(
      JSON.parse(JSON.stringify(written)),
    );
    expect(Array.from(reloaded.matrix.elements)).toEqual(
      Array.from(camera.matrix.elements),
    );
  } finally {
    native.dispose();
  }
});
