import { expect, it } from "vitest";
import { Sprite, CameraFacingSprite } from "@fourjs/render";
import { SvgRenderer } from "../src/index.js";
import {
  FakeSurface,
  sceneOf,
  views,
  triangle,
  TestGeometry,
} from "./helpers.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function corners(el) {
  const pts = el.attrs
    .get("points")
    .split(" ")
    .map((p) => p.split(",").map(Number));
  return [
    Math.min(...pts.map((p) => p[0])),
    Math.min(...pts.map((p) => p[1])),
    Math.max(...pts.map((p) => p[0])),
    Math.max(...pts.map((p) => p[1])),
  ];
}
it.each(["perspective", "orthographic"])(
  "matches screen-facing sprites and painter order in recorded r187 %s SVG",
  async (kind) => {
    const r187 = reference(kind);
    const surface = new FakeSurface(),
      native = new SvgRenderer(surface),
      view = views();
    await native.initialize();
    view[0].camera.projectionMatrix.fromArray(r187.projectionMatrix);
    view[0].camera.viewMatrix.fromArray(r187.viewMatrix);
    view[0].camera.getViewWorldMatrix = (target) =>
      target.fromArray(r187.cameraMatrix);
    const root = sceneOf();
    for (const [i, tint] of [
      [1, 0, 0, 0.5],
      [0, 1, 0, 0.5],
      [0, 0, 1, 0.5],
    ].entries()) {
      const sprite = new CameraFacingSprite({
        kind: "sprite",
        tint,
        opacity: 0.5,
      });
      sprite.transform.worldMatrix.fromArray(r187.spriteMatrices[i]);
      root.add(sprite);
    }
    native.render(root, view);
    const received = surface.children[1].children,
      expected = r187.paths;
    expect(received).toHaveLength(2);
    received.forEach((el, i) => {
      const match = expected[i].d.match(
        /^M([^,]+),([^h]+)h([^v]+)v([^h]+)h[^z]+z$/,
      );
      const [x, y, w, h] = match.slice(1).map(Number);
      const bounds = [x + 50, y + 50, x + w + 50, y + h + 50];
      corners(el).forEach((v, j) => expect(v).toBeCloseTo(bounds[j], 3));
      expect(expected[i].style).toBe(
        `fill:${el.attrs.get("fill")};fill-opacity:${el.attrs.get("fill-opacity")}`,
      );
    });
    const writes = received.map((el) => el.writes);
    native.render(root, view);
    expect(received.map((el) => el.writes)).toEqual(writes);
  },
);
it("projects native sprite anchors, rotation and extents as a single retained fill", async () => {
  const surface = new FakeSurface(),
    native = new SvgRenderer(surface),
    view = views();
  await native.initialize();
  const s = new Sprite(
    { kind: "sprite", tint: [0, 0, 1, 1] },
    { width: 2, height: 1, anchor: { x: 0, y: 0 } },
  );
  s.transform.worldMatrix.makeRotationZ(Math.PI / 2);
  native.render(sceneOf(s), view);
  expect(surface.children[1].children).toHaveLength(1);
  expect(corners(surface.children[1].children[0])).toEqual([25, 0, 50, 50]);
});
it("draws arbitrary triangle geometry using its sprite tint", async () => {
  const surface = new FakeSurface(),
    native = new SvgRenderer(surface);
  await native.initialize();
  const mesh = triangle(
    { kind: "sprite", tint: [1, 0, 0, 1] },
    new TestGeometry(new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0])),
  );
  native.render(sceneOf(mesh), views());
  expect(surface.children[1].children[0].attrs.get("fill")).toBe(
    "rgb(255,0,0)",
  );
});

it("preserves camera-facing screen rotation with perspective attenuation disabled", async () => {
  const surface = new FakeSurface(),
    native = new SvgRenderer(surface),
    view = views();
  await native.initialize();
  view[0].camera.projectionMatrix.setPerspective(Math.PI / 3, 1, 1, 10);
  view[0].camera.getViewWorldMatrix = (target) => target.identity();
  const root = sceneOf();
  for (const depth of [-2, -6]) {
    const s = new CameraFacingSprite(
      { kind: "sprite", tint: [1, 1, 1, 1] },
      {
        width: 0.4,
        height: 0.2,
        screenRotation: Math.PI / 2,
        sizeAttenuation: false,
      },
    );
    s.transform.worldMatrix.elements[14] = depth;
    root.add(s);
  }
  native.render(root, view);
  const bounds = surface.children[1].children.map(corners);
  expect(bounds).toHaveLength(2);
  expect(bounds[0]).toEqual(bounds[1]);
  expect(
    (bounds[0][2] - bounds[0][0]) / (bounds[0][3] - bounds[0][1]),
  ).toBeCloseTo(0.5, 3);
});
