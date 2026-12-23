import { expect, it } from "vitest";
import { Matrix4, Vector3 } from "@fourjs/math";
import { SunLight, Node } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("emits parallel rays from the resolved world position like r187 SunLight", () => {
  const r187 = recording.inOrder("emits parallel rays from the resolved world");

  const sun = new SunLight();
  const rig = new Node();
  expect(sun.getWorldTargetPosition(new Vector3(10, 20, 30)).toArray()).toEqual(
    [0, 0, 0],
  );
  rig.add(sun);
  expect(sun.position.toArray()).toEqual([0, 1, 0]);
  expect(sun.shadow.mapSize).toBe(1024);
  expect(sun.shadow.cascades).toBe(2);
  for (const p of [
    [0, 1, 0],
    [2, 3, -4],
    [0, 0, 0],
  ]) {
    rig.position.set(...p);
    const direction = sun.getWorldDirection(new Vector3());
    expect(direction.toArray()).toEqual(r187("expected"));
    const projection = sun.computeShadowMatrix(new Matrix4());
    const center = new Vector3().applyMatrix4(projection);
    expect(center.x).toBeCloseTo(0, 6);
    expect(center.y).toBeCloseTo(0, 6);
  }
});
