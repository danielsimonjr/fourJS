import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import {
  UnlitMaterial,
  resolveMaterialSide,
  type MaterialSide,
} from "@fourjs/materials";
import { isViewMirrored, materialFace } from "../src/index.js";

it("maps live material sides, shadow overrides and mirrored transforms without changing the material", () => {
  const m = new UnlitMaterial(),
    model = new Matrix4(),
    reflected = new Matrix4().makeScale(-1, 2, 1);
  expect(m.side).toBe("front");
  expect(m.shadowSide).toBeNull();
  for (const [i, side] of (["double", "front", "back"] as const).entries()) {
    m.side = side;
    expect(materialFace(m, model)).toBe(i);
    expect(materialFace(m, reflected)).toBe(i + 3);
    expect(resolveMaterialSide(m, true)).toBe(
      { front: "back", back: "front", double: "double" }[side],
    );
    m.shadowSide = "front";
    expect(materialFace(m, reflected, true)).toBe(4);
    m.shadowSide = null;
  }
  expect(resolveMaterialSide(undefined)).toBe("front");
  expect(() => {
    m.side = "invalid" as MaterialSide;
  }).toThrow();
  expect(() => {
    m.shadowSide = "invalid" as MaterialSide;
  }).toThrow();
  m.dispose();
});

it("combines reflected projection axes, camera transform and model winding", () => {
  const identity = new Matrix4(),
    flipY = new Matrix4().makeScale(1, -1, 1);
  for (const [projection, view, expected] of [
    [identity, identity, false],
    [flipY, identity, true],
    [identity, flipY, true],
    [flipY, flipY, false],
  ] as const) {
    const mirror = isViewMirrored(projection, view);
    expect(mirror).toBe(expected);
    expect(materialFace(undefined, identity, false, mirror)).toBe(
      expected ? 4 : 1,
    );
    expect(materialFace(undefined, flipY, false, mirror)).toBe(
      expected ? 1 : 4,
    );
  }
});
