import { expect, it } from "vitest";
import { Group, LOD, PerspectiveCamera } from "@fourjs/scene";
import { writeThreeObject, parseThreeObject } from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const reference = recorded(import.meta.url);

it("preserves actual r187 distance/zoom transitions, hysteresis and ordinary children", () => {
  const lod = new LOD(),
    hi = new Group(),
    lo = new Group(),
    helper = new Group(),
    camera = new PerspectiveCamera({ zoom: 2 });
  lod.addLevel(lo, 10, 0.2);
  lod.add(helper);
  lod.addLevel(hi, 0);
  lod.position.x = 3;
  lod.update(camera);
  const distances = [15, 20, 18, 16, 15.9, 22];
  // Levels are recorded as positions in the document's child list.
  const ref = readByThree(
    reference,
    "distance and zoom transitions",
    writeThreeObject(lod),
  );
  expect(ref.levels).toEqual([
    [lod.children.indexOf(hi), 0, 0],
    [lod.children.indexOf(lo), 10, 0.2],
  ]);
  for (const [i, distance] of distances.entries()) {
    camera.position.set(3, 0, distance);
    const expected = lod.update(camera);
    expect(ref.views[i].selected).toBe(lod.children.indexOf(expected));
    expect(ref.views[i].helperVisible).toBe(true);
  }
  expect(hi.visible).toBe(true);
  expect(lo.visible).toBe(true);
});

it("exports frozen levels per camera, falls back to authored initial state and round-trips nested empty groups", () => {
  const root = new LOD(),
    a = new LOD(),
    b = new Group(),
    near = new PerspectiveCamera(),
    far = new PerspectiveCamera();
  root.addLevel(a, 0);
  root.addLevel(b, 8, 0.1);
  root.autoUpdate = false;
  root.initialLevel = b;
  const visibility = (view, options) =>
    readByThree(
      reference,
      `level visibility, ${view}`,
      writeThreeObject(root, options),
    );
  expect(visibility("initial")).toEqual([false, true]);
  far.position.z = 20;
  root.update(far);
  root.update(near);
  expect(visibility("near camera")).toEqual([true, false]);
  expect(visibility("far camera", { lodView: far })).toEqual([false, true]);
  const asset = parseThreeObject(
    JSON.parse(JSON.stringify(writeThreeObject(root, { lodView: far }))),
  );
  expect(asset.root.autoUpdate).toBe(false);
  expect(asset.root.initialLevel.id).toBe(b.id);
  expect(asset.root.levels[0].node.levels).toEqual([]);
  asset.dispose();
});
