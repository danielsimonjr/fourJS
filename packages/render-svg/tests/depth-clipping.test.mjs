import { afterEach, expect, it, vi } from "vitest";
import * as T from "three";
import { SVGRenderer } from "three/addons/renderers/SVGRenderer.js";
import { SvgRenderer } from "../src/index.js";
import {
  FakeElement,
  FakeSurface,
  TestGeometry,
  sceneOf,
  triangle,
  views,
} from "./helpers.js";

afterEach(() => vi.unstubAllGlobals());

function referenceDocument() {
  return {
    createElementNS(_ns, tag) {
      const el = new FakeElement(tag);
      el.childNodes = el.children;
      el.style = {};
      return el;
    },
  };
}

function uniquePoints(points) {
  return [
    ...new Set(
      points.map(([x, y]) =>
        [x, y].map((n) => Math.round(n * 1000) / 1000).join(","),
      ),
    ),
  ].sort((a, b) => a.localeCompare(b));
}

it.each(["perspective", "orthographic"])(
  "clips %s faces at the near and far planes like r187 SVGRenderer",
  async (kind) => {
    vi.stubGlobal("document", referenceDocument());
    const referenceCamera =
      kind === "perspective"
        ? new T.PerspectiveCamera(70, 1, 1, 5)
        : new T.OrthographicCamera(-1, 1, 1, -1, 1, 5);
    const reference = new SVGRenderer();
    reference.setSize(100, 100);
    reference.overdraw = 0;
    const surface = new FakeSurface(),
      renderer = new SvgRenderer(surface);
    await renderer.initialize();
    const view = views();
    view[0].camera.projectionMatrix.elements.set(
      referenceCamera.projectionMatrix.elements,
    );
    for (const depths of [
      [-2, -2, -2],
      [-2, -2, -0.5],
      [-2, -0.5, -0.3],
      [-2, -6, -2],
      [-2, 0.25, -2],
      [-0.5, -0.5, -0.5],
      [-7, -7, -7],
    ]) {
      const positions = new Float32Array([
        -0.3,
        -0.4,
        depths[0],
        0.3,
        -0.4,
        depths[1],
        0.1,
        0.4,
        depths[2],
      ]);
      const scene = new T.Scene();
      const geom = new T.BufferGeometry().setAttribute(
        "position",
        new T.BufferAttribute(positions, 3),
      );
      scene.add(
        new T.Mesh(geom, new T.MeshBasicMaterial({ side: T.DoubleSide })),
      );
      reference.render(scene, referenceCamera);
      renderer.render(
        sceneOf(triangle(undefined, new TestGeometry(positions))),
        view,
      );
      const expected = reference.domElement.children.flatMap((node) =>
        [...node.attrs.get("d").matchAll(/[ML]([^,]+),([^MLz]+)/g)].map((m) => [
          Number(m[1]) + 50,
          Number(m[2]) + 50,
        ]),
      );
      const got = surface.children[1].children.flatMap((node) =>
        node.attrs
          .get("points")
          .split(" ")
          .map((point) => point.split(",").map(Number)),
      );
      expect(uniquePoints(got), String(depths)).toEqual(uniquePoints(expected));
    }
  },
);

it.each(["zero-to-one", "reversed-zero-to-one"])(
  "clips the lower projected depth to zero for %s",
  async (range) => {
    const surface = new FakeSurface(),
      renderer = new SvgRenderer(surface),
      view = views();
    await renderer.initialize();
    view[0].camera.projectionDepthRange = range;
    const positions = new Float32Array([-1, -1, -0.5, 1, -1, -0.5, 0, 1, -0.5]);
    renderer.render(
      sceneOf(triangle(undefined, new TestGeometry(positions))),
      view,
    );
    expect(surface.children[1].children).toHaveLength(0);
  },
);

it("keeps all five intersections and original vertices when a triangle spans both depth planes", async () => {
  const surface = new FakeSurface(),
    renderer = new SvgRenderer(surface),
    view = views();
  await renderer.initialize();
  const stats = { drawCalls: 0, triangles: 0 };
  renderer.statistics = stats;
  view[0].camera.projectionMatrix.makeOrthographic(-1, 1, 1, -1, 1, 5);
  const positions = new Float32Array([
    -0.3, -0.4, -0.5, 0.3, -0.4, -2, 0.1, 0.4, -6,
  ]);
  renderer.render(
    sceneOf(triangle(undefined, new TestGeometry(positions))),
    view,
  );
  // The original second vertex and four edge/plane intersections in a 100px view.
  const points = surface.children[1].children[0].attrs
    .get("points")
    .split(" ")
    .sort((a, b) => a.localeCompare(b));
  expect(points).toEqual([
    "36.818,66.364",
    "45,70",
    "51.364,37.273",
    "57.5,40",
    "65,70",
  ]);
  expect(stats).toEqual({ drawCalls: 1, triangles: 3 });
});
