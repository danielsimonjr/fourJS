import { expect, it } from "vitest";
import { Plane, Vector2, Vector3 } from "@fourjs/math";
import {
  Group,
  PerspectiveCamera,
  OrthographicCamera,
  StereoCamera,
  PlanarReflectionCamera,
  PlanarRefractionCamera,
  ScreenCamera,
  copyCamera,
  getCameraViewBounds,
  getCameraViewSize,
} from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

const matrix = (actual, expected) =>
  Array.from(expected.elements).forEach((n, i) =>
    expect(actual.elements[i]).toBeCloseTo(n, 5),
  );
it("reproduces per-eye projections and live focus changes from the r187 stereo camera", () => {
  const r187 = recording.inOrder("per-eye projections and live focus changes");

  const src = new PerspectiveCamera({
    fieldOfView: 1.1,
    near: 0.2,
    far: 89,
    aspect: 1.7,
    zoom: 1.3,
  });
  const rig = new StereoCamera({ aspect: 1, leftLayers: 3, rightLayers: 5 });
  for (const focus of [10, 3.5, Infinity]) {
    src.focus = focus;
    src.position.set(1, 3, 4);
    rig.update(src);
    for (const eye of [rig.left, rig.right]) {
      matrix(eye.projectionMatrix, r187("projectionMatrix"));
      matrix(eye.transform.worldMatrix, r187("matrixWorld"));
      expect(eye.layers).toBe(r187("mask"));
    }
  }
  rig.convergence = 5;
  src.focus = 2;
  rig.update(src);
  matrix(rig.left.projectionMatrix, r187("oracle.projectionMatrix"));
});
it("copies lens and pose independently, preserving the selected depth convention and custom projection", () => {
  const r187 = recording.inOrder("copies lens and pose independently");

  for (const native of [
    new PerspectiveCamera({
      fieldOfView: 0.8,
      aspect: 1.6,
      near: 0.2,
      far: 40,
      focus: 6,
    }),
    new OrthographicCamera({
      left: -2,
      right: 2,
      top: 1,
      bottom: -1,
      near: 0.2,
      far: 40,
    }),
  ]) {
    for (const range of [
      "negative-one-to-one",
      "zero-to-one",
      "reversed-zero-to-one",
    ]) {
      native.setViewOffset(800, 600, 23, 40, 300, 240);
      native.zoom = 1.7;
      native.updateProjectionMatrix(range);
      native.position.set(1, 2, 3);
      native.updateViewMatrix();
      native.metadata = { nested: [1] };
      native.tags.add("shot");
      const clone = copyCamera(native),
        other = copyCamera(native, new native.constructor());
      matrix(clone.projectionMatrix, r187("projectionMatrix"));
      matrix(other.inverseProjectionMatrix, r187("projectionMatrixInverse"));
      expect(clone.projectionDepthRange).toBe(range);
      expect(clone.view).not.toBe(native.view);
      expect(clone.id).not.toBe(native.id);
      expect(clone.position.toArray([])).toEqual(r187("position"));
      expect(clone.metadata.nested).not.toBe(native.metadata.nested);
      expect(clone.tags).not.toBe(native.tags);
      expect(copyCamera(native, native)).toBe(native);
      const dir = clone.getWorldDirection(new Vector3());
      expect(dir.toArray([])).toEqual(r187("getWorldDirection"));
      if (native instanceof PerspectiveCamera) {
        const min = new Vector2(),
          max = new Vector2();
        getCameraViewBounds(clone, 4, min, max);
        expect(min.x).toBeCloseTo(r187("a.x"), 5);
        expect(max.y).toBeCloseTo(r187("b.y"), 5);
        expect(getCameraViewSize(clone, 4).x).toBeCloseTo(
          r187("getViewSize.x"),
          5,
        );
      }
      native.clearViewOffset();
      native.projectionMatrix.elements[8] = 0.123;
      expect(copyCamera(native).projectionMatrix.elements[8]).toBeCloseTo(
        0.123,
      );
    }
  }
  expect(() =>
    copyCamera(new PerspectiveCamera(), new OrthographicCamera()),
  ).toThrow(/matching/);
  expect(() =>
    copyCamera(new OrthographicCamera(), new PerspectiveCamera()),
  ).toThrow(/matching/);
});

it("covers each callable in the six upstream camera prototypes", async () => {
  const r187 = recording.inOrder("covers each callable in the six upstream");

  const { readFile } = await import("node:fs/promises");
  const file = await readFile(
    new URL("../../../docs/guides/three-camera-functions.md", import.meta.url),
    "utf8",
  );
  for (const [name, count] of [
    ["Camera", 5],
    ["PerspectiveCamera", 12],
    ["OrthographicCamera", 5],
    ["StereoCamera", 1],
    ["CubeCamera", 2],
    ["ArrayCamera", 0],
  ]) {
    const section = file.split(`## ${name} (${count})`)[1].split("\n## ")[0];
    const rows = section
      .split("\n")
      .filter((r) => r.startsWith("|"))
      .slice(2);
    const names = r187("names");
    const listed = rows
      .flatMap((r) => r.split("|")[1].trim().split(", "))
      .sort();
    expect(listed).toHaveLength(count);
    expect(listed).toEqual(names);
  }
});

it("matches r187 camera views under mirrored and sheared parent transforms", () => {
  const r187 = recording.inOrder("camera views under mirrored and sheared");

  for (const camera of [new PerspectiveCamera(), new OrthographicCamera()]) {
    camera.ignoreViewScale = true;
    const parent = new Group();
    parent.add(camera);
    parent.position.set(2, -3, 5);
    for (const axes of [
      [-2, 3, 4],
      [2, -3, 4],
      [2, 3, -4],
      [2, 3, 4],
    ]) {
      parent.scale.set(...axes);
      camera.position.set(0.3, -0.5, 2);
      camera.transform.rotation.set(...r187("quaternion"));
      camera.updateViewMatrix();
      matrix(camera.viewMatrix, r187("matrixWorldInverse"));
    }
  }
});

it("retains r187 clip conventions across ordinary lens edits and independent capture passes", () => {
  const r187 = recording.inOrder("retains clip conventions across ordinary");

  const sun = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      aspect: 2,
      near: 0.1,
      far: 50,
    }),
    ortho = new OrthographicCamera({
      left: -2,
      right: 2,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 50,
    });
  for (const range of [
    "zero-to-one",
    "reversed-zero-to-one",
    "negative-one-to-one",
  ]) {
    for (const native of [sun, ortho]) {
      native.updateProjectionMatrix(range);
      native.zoom = 1.7;
      native.updateProjectionMatrix();
      matrix(native.projectionMatrix, r187("projectionMatrix"));
      matrix(native.inverseProjectionMatrix, r187("projectionMatrixInverse"));
      expect(native.projectionDepthRange).toBe(range);
    }
    const stereo = new StereoCamera({ aspect: 1 });
    stereo.update(sun);
    expect(stereo.left.projectionDepthRange).toBe(range);
    stereo.update(sun, "zero-to-one");
    expect(sun.projectionDepthRange).toBe(range);
    for (const eye of [stereo.left, stereo.right]) {
      const old = eye.projectionMatrix.clone();
      eye.updateProjectionMatrix();
      matrix(eye.projectionMatrix, old);
    }
    sun.position.set(0, 0, 2);
    const plane = new Plane(new Vector3(0, 0, 1), 0);
    for (const capture of [
      new PlanarReflectionCamera(),
      new PlanarRefractionCamera(),
    ]) {
      expect(capture.update(sun, plane)).toBe(true);
      expect(capture.projectionDepthRange).toBe(range);
      expect(capture.update(sun, plane, "reversed-zero-to-one")).toBe(true);
      const old = capture.projectionMatrix.clone();
      capture.updateProjectionMatrix();
      matrix(capture.projectionMatrix, old);
      expect(sun.projectionDepthRange).toBe(range);
    }
    const screen = new ScreenCamera({ width: 200, height: 100 });
    screen.updateProjectionMatrix(range);
    screen.width = 400;
    screen.updateProjectionMatrix();
    expect(screen.projectionDepthRange).toBe(range);
  }
});
