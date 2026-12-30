import { afterEach, expect, it, vi } from "vitest";
import { buildRenderList } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { StereoCamera as NativeStereo } from "@fourjs/scene";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/webgpu.js";

afterEach(() => vi.restoreAllMocks());

function matrix(actual, expected) {
  Array.from(expected.elements).forEach((value, index) => {
    expect(actual.elements[index]).toBeCloseTo(value, 6);
  });
}

it("uses r187 off-axis projections, world poses and each eye's layer mask", () => {
  const reference = recorded(
    new URL("../../scene/tests/camera-family-ledger.test.mjs", import.meta.url)
      .href,
  ).inOrder("per-eye projections and live focus changes");
  const camera = new F.PerspectiveCamera(
    F.MathUtils.radToDeg(1.1),
    1.7,
    0.2,
    89,
  );
  camera.zoom = 1.3;
  camera.position.set(1, 3, 4);
  const stereo = new F.StereoCamera();
  expect(stereo.isStereoCamera).toBe(true);
  for (const focus of [10, 3.5, Infinity]) {
    camera.focus = focus;
    stereo.update(camera);
    for (const eye of [stereo.cameraL, stereo.cameraR]) {
      expect(eye.isPerspectiveCamera).toBe(true);
      expect(eye.matrixAutoUpdate).toBe(false);
      matrix(eye.projectionMatrix, reference("projectionMatrix"));
      matrix(eye.matrixWorld, reference("matrixWorld"));
      expect(eye.layers.mask).toBe(reference("mask"));
      matrix(
        eye.projectionMatrixInverse,
        eye.projectionMatrix.clone().invert(),
      );
      matrix(eye.matrixWorldInverse, eye.matrixWorld.clone().invert());
    }
  }
  camera.focus = 5;
  stereo.update(camera);
  matrix(stereo.cameraL.projectionMatrix, reference("oracle.projectionMatrix"));
});

it("keeps off-axis shifts through tiled, parented and backend-specific lens updates", () => {
  const source = new F.PerspectiveCamera(39, 1, 0.2, 55);
  const parent = new F.Group().add(source);
  parent.position.set(1, 2, 3);
  parent.rotateY(0.8);
  source.position.set(2, 3, 4);
  source.setViewOffset(720, 360, 45, 18, 495, 308);
  source.filmOffset = 2;
  source.focus = 3;
  const stereo = new F.StereoCamera();
  stereo.aspect = 0.35;
  stereo.eyeSep = 0.2;
  stereo.cameraL.layers.enable(4);
  stereo.cameraR.viewport = new F.Vector4(24, 0, 24, 24);
  stereo.update(source);
  expect(stereo.cameraL.layers.mask).toBe(19);
  expect(stereo.cameraR.viewport.x).toBe(24);
  const native = new NativeStereo({ aspect: 0.35, eyeSeparation: 0.2 });
  for (const range of [
    "negative-one-to-one",
    "zero-to-one",
    "reversed-zero-to-one",
  ]) {
    native.update(source.native, range);
    for (const [eye, expected] of [
      [stereo.cameraL, native.left],
      [stereo.cameraR, native.right],
    ]) {
      eye.native.updateProjectionMatrix(range);
      matrix(eye.projectionMatrix, expected.projectionMatrix);
      matrix(eye.matrixWorld, expected.transform.worldMatrix);
      expect(eye.view).not.toBe(source.view);
    }
  }
  stereo.eyeSep = 0;
  stereo.update(source);
  matrix(stereo.cameraL.projectionMatrix, stereo.cameraR.projectionMatrix);
  stereo.eyeSep = -1;
  expect(() => stereo.update(source)).toThrow(RangeError);
  stereo.eyeSep = 0.1;
  stereo.aspect = Number.NaN;
  expect(() => stereo.update(source)).toThrow(RangeError);
  stereo.aspect = 1;
  source.focus = 0;
  expect(() => stereo.update(source)).toThrow(RangeError);
});

it("retains camera membership without implicitly reparenting external eyes", () => {
  const child = new F.PerspectiveCamera();
  const external = new F.PerspectiveCamera();
  child.viewport = new F.Vector4(0, 0, 150, 200);
  const array = new F.ArrayCamera([child, external]).add(child);
  const clone = array.clone();
  expect(array.isArrayCamera).toBe(true);
  expect(clone.cameras).not.toBe(array.cameras);
  expect(clone.cameras[0]).toBe(clone.children[0]);
  expect(clone.cameras[0].viewport).not.toBe(child.viewport);
  expect(clone.cameras[1]).toBe(external);
  expect(array.clone(false).cameras[0]).toBe(child);
});

it("submits all drawing-buffer rectangles together, clears each and resolves output once", () => {
  const backend = WebglRenderer.prototype;
  vi.spyOn(backend, "initialize").mockResolvedValue();
  vi.spyOn(backend, "initialized", "get").mockReturnValue(true);
  vi.spyOn(backend, "capabilities", "get").mockReturnValue({
    floatRenderTargets: false,
  });
  const draw = vi.spyOn(backend, "render").mockImplementation(() => {});
  const resolve = vi
    .spyOn(backend, "renderEffect")
    .mockImplementation(() => {});
  const renderer = new F.WebGLRenderer({
    canvas: { width: 200, height: 160, getContext: () => null },
  });
  const scene = new F.Scene();
  const views = new F.ArrayCamera();
  renderer.render(scene, views);
  expect(draw).not.toHaveBeenCalled();
  const left = new F.PerspectiveCamera();
  const right = new F.PerspectiveCamera();
  left.viewport = new F.Vector4(0, 0, 100, 160);
  right.viewport = new F.Vector4(100, 20, 100, 140);
  left.position.x = 4;
  views.cameras.push(left, right);
  views.add(left);
  views.position.x = 3;
  views.position.z = 20;
  const far = new F.Mesh(new F.BoxGeometry());
  far.castShadow = true;
  const lod = new F.LOD()
    .addLevel(new F.Mesh(new F.BoxGeometry()))
    .addLevel(far, 10);
  scene.add(lod);
  renderer.setClearColor(0xff0000, 0.75);
  renderer.render(scene, views);
  const submitted = draw.mock.calls[0][1];
  expect(submitted).toHaveLength(2);
  expect(submitted[0]).toMatchObject({
    cameraIndex: 0,
    clearSurface: true,
    x: 0,
    y: 0,
    width: 100,
    height: 160,
    normalized: false,
    clearColor: [1, 0, 0, 0.75],
  });
  expect(submitted[1]).toMatchObject({
    cameraIndex: 1,
    x: 100,
    y: 20,
    width: 100,
    height: 140,
    normalized: false,
    clearColor: [1, 0, 0, 0.75],
  });
  expect(submitted[1].clearSurface).toBeUndefined();
  expect(submitted[0].camera).toBe(left.native);
  expect(submitted[1].camera).toBe(right.native);
  expect(submitted[0].id).not.toBe(submitted[1].id);
  expect(left.matrixWorld.elements[12]).toBe(7);
  expect(draw).toHaveBeenCalledTimes(1);
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(lod.getCurrentLevel()).toBe(1);
  expect(lod.children.map((child) => child.native.visible)).toEqual([
    false,
    true,
  ]);
  const items = buildRenderList(scene.native, []);
  expect(items).toHaveLength(1);
  expect(items[0].castShadow).toBe(true);
  lod.autoUpdate = false;
  views.position.z = 1;
  right.viewport = undefined;
  renderer.render(scene, views);
  expect(lod.getCurrentLevel()).toBe(1);
  expect(draw.mock.calls[1][1][1].normalized).toBe(true);
  lod.autoUpdate = true;
  renderer.render(scene, views);
  expect(lod.getCurrentLevel()).toBe(0);
  renderer.autoClear = false;
  renderer.render(scene, views);
  for (const view of draw.mock.calls.at(-1)[1]) {
    expect(view.clearSurface).toBeUndefined();
    expect(view.clearColor).toBeUndefined();
  }
  left.viewport.w = -1;
  expect(() => renderer.render(scene, views)).toThrow(RangeError);
});
