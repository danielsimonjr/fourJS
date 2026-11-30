import { afterEach, expect, it, vi } from "vitest";
import * as T from "three";
import { SVGRenderer } from "three/addons/renderers/SVGRenderer.js";
import { SvgRenderer } from "../src/index.js";
import {
  FakeSurface,
  TestGeometry,
  sceneOf,
  triangle,
  views,
} from "./helpers.js";
import { referenceDocument } from "./reference-document.mjs";

afterEach(() => vi.unstubAllGlobals());
function points(x, z) {
  return [x - 0.45, -0.5, z, x + 0.45, -0.5, z, x, 0.5, z];
}
function nativeOrder(surface) {
  return surface.children[1].children.map((el) =>
    Number(el.attrs.get("points").split(",")[0]),
  );
}
function referenceOrder(reference) {
  return reference.domElement.children.flatMap((el) =>
    [...el.attrs.get("d").matchAll(/M([^,]+),/g)].map(
      (m) => Math.round((Number(m[1]) + 50) * 1000) / 1000,
    ),
  );
}

it("orders overlapping faces across and within meshes like r187 for both sort switches", async () => {
  vi.stubGlobal("document", referenceDocument());
  const reference = new SVGRenderer();
  reference.setSize(100, 100);
  reference.overdraw = 0;
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 10);
  const refScene = new T.Scene(),
    surface = new FakeSurface(),
    native = new SvgRenderer(surface),
    view = views();
  await native.initialize();
  view[0].camera.projectionMatrix.elements.set(
    camera.projectionMatrix.elements,
  );
  const objects = [];
  // All four faces overlap. The second object lies between the first object's near/far faces.
  // Two equal-depth faces keep their original index order.
  for (const [offset, vertices] of [
    [-2, [...points(-0.2, 0), ...points(-0.05, -5), ...points(0.05, 0)]],
    [-4, points(0.2, 0)],
  ]) {
    const array = new Float32Array(vertices);
    const source = new T.Mesh(
      new T.BufferGeometry().setAttribute(
        "position",
        new T.BufferAttribute(array, 3),
      ),
      new T.MeshBasicMaterial({ side: T.DoubleSide }),
    );
    source.position.z = offset;
    refScene.add(source);
    const obj = triangle(undefined, new TestGeometry(array));
    obj.transform.worldMatrix.elements[14] = offset;
    objects.push(obj);
  }
  const root = sceneOf(...objects);
  for (const [sortElements, sortObjects] of [
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ]) {
    native.sortElements = reference.sortElements = sortElements;
    native.sortObjects = reference.sortObjects = sortObjects;
    native.render(root, view);
    reference.render(refScene, camera);
    expect(nativeOrder(surface)).toEqual(referenceOrder(reference));
    expect(new Set(nativeOrder(surface)).size).toBe(4);
  }
  native.sortObjects = reference.sortObjects = true;
  native.sortElements = reference.sortElements = true;
  objects[0].renderOrder = refScene.children[0].renderOrder = 10;
  reference.render(refScene, camera);
  native.render(root, view);
  expect(nativeOrder(surface)).toEqual(referenceOrder(reference));
  const writes = surface.children[1].children.map((el) => el.writes);
  native.render(root, view);
  expect(surface.children[1].children.map((el) => el.writes)).toEqual(writes);
});

it("honors reversed depth and explicit layers for mixed lines and triangles", async () => {
  const surface = new FakeSurface(),
    r = new SvgRenderer(surface),
    view = views();
  await r.initialize();
  view[0].camera.projectionDepthRange = "reversed-zero-to-one";
  const g = new TestGeometry(new Float32Array([-1, 0, 0.1, 1, 0, 0.9]));
  g.mode = "lines";
  const line = triangle(undefined, g),
    face = triangle(
      undefined,
      new TestGeometry(new Float32Array(points(0, 0.5))),
    );
  const scene = sceneOf(face, line);
  r.render(scene, view);
  const order = () => surface.children[1].children.map((el) => el.tag);
  expect(order()).toEqual(["path", "polygon"]);
  line.renderLayer = 2;
  r.render(scene, view);
  expect(order()).toEqual(["polygon", "path"]);
});
