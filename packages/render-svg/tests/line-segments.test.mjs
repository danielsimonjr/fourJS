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

function coordinates(path, offset = 0) {
  return [...path.matchAll(/[ML]([^,]+),([^ML]+)/g)].flatMap(([, x, y]) => [
    Number(x) + offset,
    Number(y) + offset,
  ]);
}

it.each(["solid", "dashed"])(
  "matches r187 %s paths, strokes and single-plane clipping",
  async (kind) => {
    vi.stubGlobal("document", referenceDocument());
    const camera = new T.PerspectiveCamera(70, 1, 1, 5);
    const reference = new SVGRenderer();
    reference.setSize(100, 100);
    const surface = new FakeSurface(),
      renderer = new SvgRenderer(surface),
      view = views();
    await renderer.initialize();
    view[0].camera.projectionMatrix.elements.set(
      camera.projectionMatrix.elements,
    );
    const material = { color: [1, 0, 0, 0.5], opacity: 0.5 };
    const options = { color: 0xff0000, opacity: 0.25 };
    const refMat =
      kind === "solid"
        ? new T.LineBasicMaterial(options)
        : new T.LineDashedMaterial({
            ...options,
            linewidth: 3,
            dashSize: 5,
            gapSize: 2,
            linecap: "square",
          });
    if (kind === "dashed")
      renderer.setLineStyle(material, {
        width: 3,
        dash: [5, 2],
        cap: "square",
      });
    for (const [a, b, x] of [
      [-2, -2, 0],
      [-0.2, -2, 0],
      [-2, -0.5, 0],
      [-2, -6, 0],
      [-6, -2, 0],
      [0.2, -2, 0],
      [-0.5, -0.4, 0],
      [-6, -8, 0],
      [-2, -2, 12],
    ]) {
      const positions = new Float32Array([x - 0.3, 0.2, a, x + 0.3, -0.2, b]);
      const g = new TestGeometry(positions, new Uint16Array([0, 1]));
      g.mode = "lines";
      const scene = sceneOf(triangle(material, g));
      renderer.render(scene, view);
      const refScene = new T.Scene(),
        geometry = new T.BufferGeometry().setAttribute(
          "position",
          new T.BufferAttribute(positions, 3),
        );
      geometry.setIndex([0, 1]);
      refScene.add(new T.LineSegments(geometry, refMat));
      reference.render(refScene, camera);
      const got = surface.children[1].children,
        expected = reference.domElement.children;
      expect(got.length).toBe(expected.length);
      if (!expected.length) continue;
      expect(got[0].attrs.get("style")).toBe(expected[0].attrs.get("style"));
      const referenceCoords = coordinates(expected[0].attrs.get("d"), 50);
      coordinates(got[0].attrs.get("d")).forEach((v, i) =>
        expect(v).toBeCloseTo(referenceCoords[i], 3),
      );
      const writes = got[0].writes;
      renderer.render(scene, view);
      expect(got[0].writes).toBe(writes);
    }
  },
);

it("validates stroke lengths and restores defaults while retaining the path", async () => {
  const surface = new FakeSurface(),
    renderer = new SvgRenderer(surface),
    view = views();
  await renderer.initialize();
  const g = new TestGeometry(new Float32Array([-1, 0, 0, 1, 0, 0]));
  g.mode = "lines";
  const material = { color: [0, 0, 1, 1] },
    scene = sceneOf(triangle(material, g));
  for (const invalid of [
    { width: -1 },
    { cap: "flat" },
    { dash: [0, 0] },
    { dash: [1, -1] },
  ])
    expect(() => renderer.setLineStyle(material, invalid)).toThrow(RangeError);
  renderer.setLineStyle(material, { width: 4, cap: "butt", dash: [3, 1] });
  renderer.render(scene, view);
  const path = surface.children[1].children[0];
  renderer.setLineStyle(material);
  renderer.render(scene, view);
  expect(path).toBe(surface.children[1].children[0]);
  expect(path.attrs.get("style")).toBe(
    "fill:none;stroke:rgb(0,0,255);stroke-opacity:1;stroke-width:1;stroke-linecap:round",
  );
});

it("clips both ends of a segment and honors a non-indexed partial draw", async () => {
  const surface = new FakeSurface(),
    renderer = new SvgRenderer(surface);
  await renderer.initialize();
  renderer.statistics = { drawCalls: 0, triangles: 0, instances: 0 };
  const g = new TestGeometry(
    new Float32Array([0, 1, 0, 1, 1, 0, -1, 0, -2, 1, 0, 2, 1, 0, 0]),
  );
  g.mode = "lines";
  g.drawCount = 7;
  g.drawRange = { start: 2, count: 3 };
  renderer.render(sceneOf(triangle(undefined, g)), views());
  expect(surface.children[1].children.map((el) => el.attrs.get("d"))).toEqual([
    "M37.5,50L62.5,50",
  ]);
  expect(renderer.statistics.drawCalls).toBe(1);
  expect(renderer.statistics.triangles).toBe(0);
});
