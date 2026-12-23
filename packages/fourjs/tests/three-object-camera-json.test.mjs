import { expect, it } from "vitest";
import {
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  resolveWorldTransform,
} from "@fourjs/scene";
import { parseThreeObject, writeThreeObject } from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const reference = recorded(import.meta.url);

/** fourJS stores lens angles in radians (§7a), so one degree round trip can move the last bits. */
function expectSameDegrees(actual, expected) {
  expect(Math.abs(actual - expected)).toBeLessThan(1e-9);
}

/**
 * Helpers for the adversarial rows (#1383a). Where fourJS and r187 can
 * disagree, the row compares fourJS with values recorded from r187 instead of
 * asserting a fourJS-only expectation.
 */
function load(object) {
  return { metadata: { version: 4.7, type: "Object" }, object };
}

/** Read one record with fourJS. `lens` is what r187 read from the same record. */
function projection(name, json) {
  const lens = reference(`${name}, read by r187`);
  const native = parseThreeObject(JSON.parse(JSON.stringify(json)));
  native.root.updateProjectionMatrix();
  return { lens, native };
}

function expectMatrixClose(actual, expected, digits = 9) {
  for (let i = 0; i < 16; i++)
    expect(actual[i]).toBeCloseTo(expected[i], digits);
}

it("round-trips a fully authored perspective camera through r187 ObjectLoader in both directions", () => {
  const { json, projectionMatrix } = reference("perspective");
  const authoredMatrix = json.object.matrix;
  const authoredView = json.object.view;
  expect(json.object.view).toEqual({
    enabled: true,
    fullWidth: 32,
    fullHeight: 18,
    offsetX: 7,
    offsetY: 4,
    width: 11,
    height: 6,
  });

  const native = parseThreeObject(json);
  try {
    const camera = native.root;
    expect(camera).toBeInstanceOf(PerspectiveCamera);
    expect(camera instanceof OrthographicCamera).toBe(false);
    expect(camera.id).toBe(json.object.uuid);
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
    camera.transform.updateLocalMatrix();
    for (let i = 0; i < 16; i++) {
      expect(camera.projectionMatrix.elements[i]).toBeCloseTo(
        projectionMatrix[i],
        6,
      );
      expect(camera.transform.localMatrix.elements[i]).toBeCloseTo(
        authoredMatrix[i],
        9,
      );
    }

    const written = writeThreeObject(camera);
    expect(written.object.type).toBe("PerspectiveCamera");
    expect(written.object.uuid).toBe(json.object.uuid);
    expect(written.object.userData).toEqual({ threeFocus: 12.5 });
    const rewritten = readByThree(reference, "perspective export", written);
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
    expect(rewritten.up).toEqual([0, 0, 1]);
    for (let i = 0; i < 16; i++)
      expect(rewritten.projectionMatrix[i]).toBeCloseTo(projectionMatrix[i], 6);
  } finally {
    native.dispose();
  }
});

it("preserves a matrix-owned perspective camera and its layer mask bit for bit", () => {
  const json = reference("matrix-owned perspective");
  const authoredMatrix = json.object.matrix;
  expect(json.object.matrixAutoUpdate).toBe(false);

  const native = parseThreeObject(json);
  try {
    const camera = native.root;
    expect(camera.transform.matrixAutoUpdate).toBe(false);
    expect(camera.transform.localMatrix.elements).toEqual(
      new Float64Array(authoredMatrix),
    );
    expect(camera.zoom).toBe(0.6);
    expect(camera.focus).toBe(2.25);
    expect(camera.filmGauge).toBe(16);
    expect(camera.filmOffset).toBe(-1.5);
    expect(camera.layers).toBe(18);
    expectSameDegrees((camera.fieldOfView * 180) / Math.PI, 41);

    const written = writeThreeObject(camera);
    expect(written.object.matrixAutoUpdate).toBe(false);
    const rewritten = readByThree(reference, "matrix-owned export", written);
    expect(rewritten.matrixAutoUpdate).toBe(false);
    expect(rewritten.matrix).toEqual(authoredMatrix);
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
  const { json, projectionMatrix } = reference("orthographic");
  const authoredMatrix = json.object.matrix;
  const authoredView = json.object.view;

  expect(json.object.fov).toBeUndefined();
  const native = parseThreeObject(json);
  try {
    const camera = native.root;
    expect(camera).toBeInstanceOf(OrthographicCamera);
    expect(camera instanceof PerspectiveCamera).toBe(false);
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
    camera.transform.updateLocalMatrix();
    for (let i = 0; i < 16; i++) {
      expect(camera.projectionMatrix.elements[i]).toBeCloseTo(
        projectionMatrix[i],
        6,
      );
      expect(camera.transform.localMatrix.elements[i]).toBeCloseTo(
        authoredMatrix[i],
        9,
      );
    }

    const written = writeThreeObject(camera);
    expect(written.object.type).toBe("OrthographicCamera");
    expect(written.object.fov).toBeUndefined();
    expect(written.object.focus).toBeUndefined();
    const rewritten = readByThree(reference, "orthographic export", written);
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
    expect(rewritten.up).toEqual([0, 0, 1]);
    for (let i = 0; i < 16; i++)
      expect(rewritten.projectionMatrix[i]).toBeCloseTo(projectionMatrix[i], 6);
  } finally {
    native.dispose();
  }
});

it("keeps a cleared view tile and the authored aspect instead of re-deriving the full image", () => {
  // `full` is r187's projection of this record. `cropped` is its projection after
  // view.enabled is set again.
  const { json, full, cropped } = reference("cleared tile");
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

  const native = parseThreeObject(json);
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
    expect(camera.aspect).toBe(1.25);
    expect(camera.view).toEqual(clearedView);
    for (let i = 0; i < 16; i++)
      expect(camera.projectionMatrix.elements[i]).toBeCloseTo(full[i], 6);

    // The retained tile still crops when re-enabled on both engines.
    camera.view.enabled = true;
    camera.updateProjectionMatrix();
    expect(cropped[0]).not.toBe(full[0]);
    expect(cropped[5]).not.toBe(full[5]);
    for (let i = 0; i < 16; i++)
      expect(camera.projectionMatrix.elements[i]).toBeCloseTo(cropped[i], 6);
  } finally {
    native.dispose();
  }
});

it("imports a camera hierarchy, keeps fixed-matrix children and survives parent edits", () => {
  const angles = [0.9, -0.55];
  // `worlds` holds the world matrix that r187 gives the loaded orthographic
  // camera after each edit of the root's rotation.z.
  const { json, worlds } = reference("camera hierarchy");
  const authoredPlanMatrix = json.object.children[1].matrix;
  expect(json.object.children[0].type).toBe("PerspectiveCamera");
  expect(json.object.children[1].type).toBe("OrthographicCamera");
  expect(json.object.children[1].fov).toBeUndefined();

  const native = parseThreeObject(json);
  try {
    const nativePlan = native.root.children[1];
    expect(nativePlan).toBeInstanceOf(OrthographicCamera);
    expect(nativePlan instanceof PerspectiveCamera).toBe(false);
    expect(nativePlan.transform.localMatrix.elements).toEqual(
      new Float64Array(authoredPlanMatrix),
    );

    // Two parent rotation edits must leave the authored pivot and the fixed
    // child matrix alone while both engines still agree on the child's world.
    for (const [step, angle] of angles.entries()) {
      native.root.transform.rotation.set(
        0,
        0,
        Math.sin(angle / 2),
        Math.cos(angle / 2),
      );
      native.root.transform.updateLocalMatrix();
      expect(nativePlan.transform.localMatrix.elements).toEqual(
        new Float64Array(authoredPlanMatrix),
      );
      const world = resolveWorldTransform(nativePlan).elements;
      for (let i = 0; i < 16; i++)
        expect(world[i]).toBeCloseTo(worlds[step][i], 9);
    }
    expect(native.root.transform.pivot.toArray()).toEqual([2, -1, 0.5]);

    const written = writeThreeObject(native.root);
    expect(written.object.children[1].type).toBe("OrthographicCamera");
    expect(written.object.children[1].fov).toBeUndefined();
    const rewritten = readByThree(
      reference,
      "camera hierarchy export",
      written,
    );
    const { plan } = rewritten;
    expect(plan.isOrthographicCamera).toBe(true);
    expect(plan.matrixAutoUpdate).toBe(false);
    expect(plan.matrix).toEqual(authoredPlanMatrix);
    expect(rewritten.children[0].pivot).toBeNull();
    expect(rewritten.pivot).toEqual([2, -1, 0.5]);
    for (let i = 0; i < 16; i++)
      expect(plan.matrixWorld[i]).toBeCloseTo(worlds[1][i], 9);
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
  const { json, projectionMatrix } = reference("disagreeing tile");
  expect(json.object.aspect).toBe(0.75);

  const { lens, native } = projection("disagreeing tile", json);
  try {
    expect(lens.aspect).toBe(0.75);
    expect(native.root.aspect).toBe(0.75);
    expect(native.root.view).toEqual(json.object.view);
    expectMatrixClose(
      Array.from(native.root.projectionMatrix.elements),
      lens.projectionMatrix,
    );

    // The same record written back must not drift the aspect either.
    const written = writeThreeObject(native.root);
    expect(written.object.aspect).toBe(0.75);
    expect(written.object.view).toEqual(json.object.view);
    const reloaded = readByThree(reference, "disagreeing tile export", written);
    expect(reloaded.aspect).toBe(0.75);
    expectMatrixClose(reloaded.projectionMatrix, projectionMatrix);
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

  const { lens, native } = projection("view without enabled", json);
  try {
    // r187: truthiness of the missing flag leaves the full frustum.
    expect(lens.view.enabled).toBeUndefined();
    expect(lens.projectionMatrix[0]).toBeCloseTo(
      reference("full projection"),
      12,
    );
    expect(native.root.projectionMatrix.elements[0]).toBeCloseTo(
      lens.projectionMatrix[0],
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
    const { lens, native } = projection(`empty view, ${type}`, empty);
    try {
      expect(lens.view.enabled).toBeUndefined();
      expect(native.root.view.enabled).toBeUndefined();
      expectMatrixClose(
        Array.from(native.root.projectionMatrix.elements),
        lens.projectionMatrix,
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
  const { json, camera, matrixWorld, matrixWorldInverse } =
    reference("scaled parent");
  const native = parseThreeObject(json);
  try {
    native.root.transform.updateLocalMatrix();
    const nativeCamera = native.nodes.get(camera);

    // A sheared (rotated × non-uniformly scaled) hierarchy is the harder case:
    // the world matrix carries shear, and both engines still have to agree.
    expectMatrixClose(
      Array.from(resolveWorldTransform(nativeCamera).elements),
      matrixWorld,
    );
    nativeCamera.updateViewMatrix();
    expectMatrixClose(
      Array.from(nativeCamera.viewMatrix.elements),
      matrixWorldInverse,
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
    const json = reference(`layer ${layer}`);
    expect(json.object.layers).toBe((1 << layer) >>> 0);

    const native = parseThreeObject(json);
    try {
      expect(native.root.layers).toBe((1 << layer) >>> 0);
      const written = writeThreeObject(native.root);
      expect(written.object.layers).toBe((1 << layer) >>> 0);
      const reloaded = readByThree(reference, `layer ${layer} export`, written);
      expect(reloaded.layers.mask).toBe((1 << layer) >>> 0);
    } finally {
      native.dispose();
    }
  }

  const native = parseThreeObject(reference("all layers"));
  try {
    const written = writeThreeObject(native.root);
    expect(written.object.layers).toBe(0xffffffff);
    const reloaded = readByThree(reference, "all layers export", written);
    expect(reloaded.layers.mask).toBe(0xffffffff);
  } finally {
    native.dispose();
  }
});

it("matches r187 projection for a tile that runs past the full image", () => {
  // Offsets larger than the full image are legal: r187 does no clamping, so
  // the crop can start outside the frame. A clipper added to the reader would
  // keep the same `view` record but project differently.
  const json = reference("tile past the image");

  const { lens, native } = projection("tile past the image", json);
  try {
    expect(native.root.view).toEqual(json.object.view);
    expectMatrixClose(
      Array.from(native.root.projectionMatrix.elements),
      lens.projectionMatrix,
    );
  } finally {
    native.dispose();
  }
});

it("matches r187 when a disabled tile is re-enabled after loading", () => {
  // `clearViewOffset` keeps the tile so a viewer can restore the tile later.
  // Both engines must crop identically from the retained record, otherwise the
  // retained tile is only decorative.
  // `enabled` is what r187 reads after view.enabled is set on the loaded camera.
  const { json, enabled } = reference("disabled tile");

  const { lens, native } = projection("disabled tile", json);
  try {
    expectMatrixClose(
      Array.from(native.root.projectionMatrix.elements),
      lens.projectionMatrix,
    );
    native.root.view.enabled = true;
    native.root.updateProjectionMatrix();
    expect(native.root.aspect).toBe(enabled.aspect);
    expectMatrixClose(
      Array.from(native.root.projectionMatrix.elements),
      enabled.projectionMatrix,
    );
  } finally {
    native.dispose();
  }
});

it("survives a hierarchy of fixed-matrix containers above a camera", () => {
  // Two levels of matrix-owned containers with non-orthogonal bases exercise
  // the writer's local-matrix path, which the single-level row does not reach.
  const { json, matrixWorld } = reference("fixed containers");
  const native = parseThreeObject(json);
  try {
    native.root.transform.updateLocalMatrix();
    const { matrix } = json.object.children[0].children[0];
    const nativeCamera = native.root.children[0].children[0];
    expectMatrixClose(
      Array.from(nativeCamera.transform.localMatrix.elements),
      matrix,
    );
    expectMatrixClose(
      Array.from(resolveWorldTransform(nativeCamera).elements),
      matrixWorld,
    );

    const written = writeThreeObject(native.root);
    expect(written.object.children[0].children[0].matrix).toEqual(matrix);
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
  const reloaded = readByThree(reference, "native lens", written);
  camera.transform.updateLocalMatrix();
  expectMatrixClose(
    reloaded.projectionMatrix,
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
  const { json, angles } = reference("fov sweep");
  expect(angles).toHaveLength(26);
  for (const authored of angles) {
    json.object.fov = authored;
    const native = parseThreeObject(json);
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
  const json = reference("default perspective");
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
    const reloaded = readByThree(
      reference,
      "default perspective export",
      written,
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
  const json = reference("sheared camera");
  const native = parseThreeObject(json);
  try {
    expect(Array.from(native.root.transform.localMatrix.elements)).toEqual(
      json.object.matrix,
    );
    const written = writeThreeObject(native.root);
    expect(written.object.matrix).toEqual(json.object.matrix);
    expect(written.object.matrixAutoUpdate).toBe(false);
    const reloaded = readByThree(reference, "sheared camera export", written);
    expect(reloaded.matrix).toEqual(json.object.matrix);
  } finally {
    native.dispose();
  }
});
