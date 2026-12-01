import { expect, it } from "vitest";
import * as T from "three";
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

const matrix = (actual, expected) =>
  Array.from(expected.elements).forEach((n, i) =>
    expect(actual.elements[i]).toBeCloseTo(n, 5),
  );
it("reproduces per-eye projections and live focus changes from the r187 stereo camera", () => {
  const src = new PerspectiveCamera({
    fieldOfView: 1.1,
    near: 0.2,
    far: 89,
    aspect: 1.7,
    zoom: 1.3,
  });
  const upstream = new T.PerspectiveCamera((1.1 * 180) / Math.PI, 1.7, 0.2, 89);
  upstream.zoom = 1.3;
  const rig = new StereoCamera({ aspect: 1, leftLayers: 3, rightLayers: 5 }),
    oracle = new T.StereoCamera();
  for (const focus of [10, 3.5, Infinity]) {
    src.focus = upstream.focus = focus;
    src.position.set(1, 3, 4);
    upstream.position.set(1, 3, 4);
    upstream.updateProjectionMatrix();
    upstream.updateMatrixWorld();
    oracle.update(upstream);
    rig.update(src);
    for (const [eye, ref] of [
      [rig.left, oracle.cameraL],
      [rig.right, oracle.cameraR],
    ]) {
      matrix(eye.projectionMatrix, ref.projectionMatrix);
      ref.updateMatrixWorld();
      matrix(eye.transform.worldMatrix, ref.matrixWorld);
      expect(eye.layers).toBe(ref.layers.mask);
    }
  }
  rig.convergence = 5;
  src.focus = 2;
  upstream.focus = 5;
  oracle.update(upstream);
  rig.update(src);
  matrix(rig.left.projectionMatrix, oracle.cameraL.projectionMatrix);
});
it("copies lens and pose independently, preserving the selected depth convention and custom projection", () => {
  for (const [native, ref] of [
    [
      new PerspectiveCamera({
        fieldOfView: 0.8,
        aspect: 1.6,
        near: 0.2,
        far: 40,
        focus: 6,
      }),
      new T.PerspectiveCamera((0.8 * 180) / Math.PI, 1.6, 0.2, 40),
    ],
    [
      new OrthographicCamera({
        left: -2,
        right: 2,
        top: 1,
        bottom: -1,
        near: 0.2,
        far: 40,
      }),
      new T.OrthographicCamera(-2, 2, 1, -1, 0.2, 40),
    ],
  ]) {
    for (const range of [
      "negative-one-to-one",
      "zero-to-one",
      "reversed-zero-to-one",
    ]) {
      ref.coordinateSystem =
        range === "negative-one-to-one"
          ? T.WebGLCoordinateSystem
          : T.WebGPUCoordinateSystem;
      ref._reversedDepth = range === "reversed-zero-to-one";
      native.setViewOffset(800, 600, 23, 40, 300, 240);
      ref.setViewOffset(800, 600, 23, 40, 300, 240);
      native.zoom = ref.zoom = 1.7;
      native.updateProjectionMatrix(range);
      ref.updateProjectionMatrix();
      native.position.set(1, 2, 3);
      native.updateViewMatrix();
      ref.position.set(1, 2, 3);
      ref.updateMatrixWorld();
      native.metadata = { nested: [1] };
      native.tags.add("shot");
      const clone = copyCamera(native),
        other = copyCamera(native, new native.constructor());
      matrix(clone.projectionMatrix, ref.clone(false).projectionMatrix);
      matrix(other.inverseProjectionMatrix, ref.projectionMatrixInverse);
      expect(clone.projectionDepthRange).toBe(range);
      expect(clone.view).not.toBe(native.view);
      expect(clone.id).not.toBe(native.id);
      expect(clone.position.toArray([])).toEqual(ref.position.toArray());
      expect(clone.metadata.nested).not.toBe(native.metadata.nested);
      expect(clone.tags).not.toBe(native.tags);
      expect(copyCamera(native, native)).toBe(native);
      const dir = clone.getWorldDirection(new Vector3());
      expect(dir.toArray([])).toEqual(
        ref.getWorldDirection(new T.Vector3()).toArray(),
      );
      if (native instanceof PerspectiveCamera) {
        const min = new Vector2(),
          max = new Vector2(),
          a = new T.Vector2(),
          b = new T.Vector2();
        getCameraViewBounds(clone, 4, min, max);
        ref.getViewBounds(4, a, b);
        expect(min.x).toBeCloseTo(a.x, 5);
        expect(max.y).toBeCloseTo(b.y, 5);
        expect(getCameraViewSize(clone, 4).x).toBeCloseTo(
          ref.getViewSize(4, a).x,
          5,
        );
      }
      native.clearViewOffset();
      ref.clearViewOffset();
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
  const { readFile } = await import("node:fs/promises");
  const file = await readFile(
    new URL("../../../docs/guides/three-camera-functions.md", import.meta.url),
    "utf8",
  );
  for (const [type, count] of [
    [T.Camera, 5],
    [T.PerspectiveCamera, 12],
    [T.OrthographicCamera, 5],
    [T.StereoCamera, 1],
    [T.CubeCamera, 2],
    [T.ArrayCamera, 0],
  ]) {
    const section = file
      .split(`## ${type.name} (${count})`)[1]
      .split("\n## ")[0];
    const rows = section
      .split("\n")
      .filter((r) => r.startsWith("|"))
      .slice(2);
    const names = Object.getOwnPropertyNames(type.prototype).filter(
      (k) =>
        k !== "constructor" &&
        typeof Object.getOwnPropertyDescriptor(type.prototype, k).value ===
          "function",
    );
    expect(names).toHaveLength(count);
    expect(
      rows.flatMap((r) => r.split("|")[1].trim().split(", ")).sort(),
    ).toEqual(names.sort());
  }
});

it("matches r187 camera views under mirrored and sheared parent transforms", () => {
  for (const [camera, ref] of [
    [new PerspectiveCamera(), new T.PerspectiveCamera()],
    [new OrthographicCamera(), new T.OrthographicCamera()],
  ]) {
    camera.ignoreViewScale = true;
    const parent = new Group(),
      referenceParent = new T.Group();
    parent.add(camera);
    referenceParent.add(ref);
    parent.position.set(2, -3, 5);
    referenceParent.position.set(2, -3, 5);
    for (const axes of [
      [-2, 3, 4],
      [2, -3, 4],
      [2, 3, -4],
      [2, 3, 4],
    ]) {
      parent.scale.set(...axes);
      referenceParent.scale.set(...axes);
      camera.position.set(0.3, -0.5, 2);
      ref.position.set(0.3, -0.5, 2);
      ref.rotation.set(0.35, 0.6, -0.15);
      camera.transform.rotation.set(...ref.quaternion.toArray());
      ref.updateWorldMatrix(true, false);
      camera.updateViewMatrix();
      matrix(camera.viewMatrix, ref.matrixWorldInverse);
    }
  }
});

it("retains r187 clip conventions across ordinary lens edits and independent capture passes", () => {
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
    for (const [native, reference] of [
      [sun, new T.PerspectiveCamera(60, 2, 0.1, 50)],
      [ortho, new T.OrthographicCamera(-2, 2, 1, -1, 0.1, 50)],
    ]) {
      reference.coordinateSystem =
        range === "negative-one-to-one"
          ? T.WebGLCoordinateSystem
          : T.WebGPUCoordinateSystem;
      reference._reversedDepth = range === "reversed-zero-to-one";
      native.updateProjectionMatrix(range);
      native.zoom = reference.zoom = 1.7;
      native.updateProjectionMatrix();
      reference.updateProjectionMatrix();
      matrix(native.projectionMatrix, reference.projectionMatrix);
      matrix(native.inverseProjectionMatrix, reference.projectionMatrixInverse);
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
