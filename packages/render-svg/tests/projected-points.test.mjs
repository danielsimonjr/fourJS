import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import { PointCloud } from "@fourjs/render";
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

function pointSource(positions, indices) {
  const g = new TestGeometry(
    new Float32Array(positions),
    indices && new Uint16Array(indices),
  );
  g.mode = "points";
  g.drawRange = { start: 0, count: Infinity };
  return g;
}
function nativeBounds(el) {
  const pts = el.attrs
    .get("points")
    .split(" ")
    .map((p) => p.split(",").map(Number));
  return [pts[0][0], pts[0][1], pts[1][0] - pts[0][0], pts[2][1] - pts[0][1]];
}
it.each(["perspective", "orthographic"])(
  "matches transformed point cloud positions, footprints, fill and depth order in recorded r187 %s SVG",
  async (kind) => {
    const surface = new FakeSurface(),
      native = new SvgRenderer(surface),
      view = views();
    await native.initialize();
    const { projectionMatrix } = view[0].camera;
    if (kind === "perspective")
      projectionMatrix.setPerspective((70 * Math.PI) / 180, 1, 1, 9);
    else projectionMatrix.makeOrthographic(-2, 2, 2, -2, 1, 9);
    const source = pointSource([
      -0.2, 0.1, 0, 0.4, 0.2, -3, 0, 0, 8, 0, 0, -15,
    ]);
    const r187 = reference(kind);
    const cloud = new PointCloud(source, {
      kind: "standard",
      unlit: true,
      baseColor: [0, 1, 0, 0.5],
      opacity: 0.5,
      size: 0.4,
      sizeAttenuation: true,
    });
    cloud.transform.worldMatrix.copy(new Matrix4().fromArray(r187.matrixWorld));
    native.render(sceneOf(cloud), view);
    const received = surface.children[1].children;
    // r187 filled every point with rgb(0,255,0) at 0.25 opacity.
    const expected = r187.points;
    expect(received).toHaveLength(2);
    received.forEach((el, i) => {
      expect(el.attrs.get("fill")).toBe("rgb(0,255,0)");
      expect(el.attrs.get("fill-opacity")).toBe("0.25");
      nativeBounds(el).forEach((v, j) =>
        expect(Math.abs(v - expected[i][j])).toBeLessThan(0.0011),
      );
    });
  },
);
it("applies indexed ranges, per-point RGBA, fixed pixel sizes and viewport origin", async () => {
  const surface = new FakeSurface(),
    native = new SvgRenderer(surface);
  await native.initialize();
  native.resize(200, 100);
  const source = pointSource([-1, 0, 0, 1, 0, 0, 0, 0, 0], [2, 0, 1]);
  source.drawRange = { start: 1, count: 1 };
  source.colors = new Float32Array([0, 1, 0, 0.4, 1, 0, 0, 1, 0, 0, 1, 1]);
  const cloud = new PointCloud(source, {
    kind: "standard",
    unlit: true,
    baseColor: [1, 1, 1, 0.5],
    vertexColors: true,
    size: 4,
    sizeAttenuation: false,
  });
  native.render(
    sceneOf(cloud),
    views(undefined, { x: 0.5, width: 0.5, height: 1, normalized: true }),
  );
  const [el] = surface.children[1].children;
  expect(surface.children[1].children).toHaveLength(1);
  expect(nativeBounds(el)).toEqual([123, 48, 4, 4]);
  expect(el.attrs.get("fill")).toBe("rgb(0,255,0)");
  expect(el.attrs.get("fill-opacity")).toBe("0.2");
});
it("draws plain unlit point geometry without a PointCloud", async () => {
  const surface = new FakeSurface(),
    native = new SvgRenderer(surface);
  await native.initialize();
  native.render(sceneOf(triangle(undefined, pointSource([0, 0, 0]))), views());
  expect(nativeBounds(surface.children[1].children[0])).toEqual([
    37.5, 37.5, 25, 25,
  ]);
});
