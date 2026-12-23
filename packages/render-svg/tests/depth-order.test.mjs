import { expect, it } from "vitest";
import { SvgRenderer } from "../src/index.js";
import {
  FakeSurface,
  TestGeometry,
  sceneOf,
  triangle,
  views,
} from "./helpers.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function points(x, z) {
  return [x - 0.45, -0.5, z, x + 0.45, -0.5, z, x, 0.5, z];
}
function nativeOrder(surface) {
  return surface.children[1].children.map((el) =>
    Number(el.attrs.get("points").split(",")[0]),
  );
}

it("orders overlapping faces across and within meshes like recorded r187 for both sort switches", async () => {
  const surface = new FakeSurface(),
    native = new SvgRenderer(surface),
    view = views();
  await native.initialize();
  view[0].camera.projectionMatrix.makeOrthographic(-1, 1, 1, -1, 1, 10);

  const objects = [];
  // All four faces overlap. The second object lies between the first object's near/far faces.
  // Two equal-depth faces keep their original index order.
  for (const [offset, vertices] of [
    [-2, [...points(-0.2, 0), ...points(-0.05, -5), ...points(0.05, 0)]],
    [-4, points(0.2, 0)],
  ]) {
    const array = new Float32Array(vertices);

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
    native.sortElements = sortElements;
    native.sortObjects = sortObjects;
    native.render(root, view);
    expect(nativeOrder(surface)).toEqual(
      reference(`elements ${sortElements}, objects ${sortObjects}`),
    );
    expect(new Set(nativeOrder(surface)).size).toBe(4);
  }
  native.sortObjects = true;
  native.sortElements = true;
  objects[0].renderOrder = 10;
  native.render(root, view);
  expect(nativeOrder(surface)).toEqual(reference("render order"));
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
