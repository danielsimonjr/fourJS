import { expect, it } from "vitest";
import { Object3D } from "three";
import { FlyControls as Reference } from "three/addons/controls/FlyControls.js";
import { Group } from "@fourjs/scene";
import { FlyControls } from "../src/fly-controls.js";
it("reports flight movement and rotation on the same frames as r187", () => {
  const n = new Group(),
    r = new Object3D(),
    controls = new FlyControls(n),
    oracle = new Reference(r);
  const observed = [],
    expected = [];
  let frame = 0;
  controls.on("change", () => observed.push(frame));
  oracle.addEventListener("change", () => expected.push(frame));
  function step(dt) {
    frame++;
    controls.update(dt);
    oracle.update(dt);
    expect(observed).toEqual(expected);
  }
  function key(code, pressed) {
    controls.key(code, pressed);
    oracle[pressed ? "_onKeyDown" : "_onKeyUp"]({ code });
  }
  step(0);
  key("KeyW", true);
  for (let i = 0; i < 6; i++) step(0.0003);
  key("KeyW", false);
  step(1);
  key("KeyQ", true);
  step(1);
  key("KeyQ", false);
  step(1);
  controls.enabled = oracle.enabled = false;
  n.position.set(7, 0, 0);
  r.position.set(7, 0, 0);
  step(0);
  controls.enabled = oracle.enabled = true;
  step(0);
  expect(expected).toEqual([5, 9, 12]);
  controls.dispose();
  n.position.x++;
  controls.update(0);
  expect(observed).toEqual(expected);
});
