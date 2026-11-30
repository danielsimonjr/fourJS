import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import {
  UnlitMaterial,
  resolveMaterialSide,
  type MaterialSide,
} from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
import { Scene } from "@fourjs/scene";
import {
  isViewMirrored,
  materialFace,
  Mesh,
  buildRenderList,
  orderedTransparentFaces,
  renderItemFace,
  RenderBatcher,
} from "../src/index.js";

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

it("preserves ordinary draws and keeps transparent back and front passes separate", () => {
  const material = new UnlitMaterial({
    side: "double",
    transparent: true,
    forceSinglePass: true,
  });
  const geometry = planeGeometry(),
    scene = new Scene();
  scene.add(new Mesh(geometry, material));
  const items = buildRenderList(scene, []);
  expect(orderedTransparentFaces(items)).toBe(items);
  material.forceSinglePass = false;
  const pairs = orderedTransparentFaces(items);
  expect(pairs.map((item) => item.colorSide)).toEqual(["back", "front"]);
  expect(items[0].colorSide).toBeUndefined();
  expect(pairs.map((item) => renderItemFace(item))).toEqual([2, 1]);
  expect(pairs.map((item) => renderItemFace(item, true))).toEqual([5, 4]);
  const batcher = new RenderBatcher();
  expect(batcher.next(pairs, 0)).toBeNull();
  expect(batcher.nextInstanced(pairs, 0)).toBeNull();
  material.side = "front";
  expect(orderedTransparentFaces(items)).toBe(items);
  batcher.dispose();
  geometry.dispose();
  material.dispose();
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
