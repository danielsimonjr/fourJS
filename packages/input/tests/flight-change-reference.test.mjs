import { expect, it } from "vitest";
import { Group } from "@fourjs/scene";
import { FlyControls } from "../src/fly-controls.js";
it("reports flight movement and rotation on the same frames as r187", () => {
  // Frames on which three r187 FlyControls dispatches change for this script.
  const expected = [5, 9, 12];
  const n = new Group(),
    controls = new FlyControls(n);
  const observed = [];
  let frame = 0;
  controls.on("change", () => observed.push(frame));
  function step(dt) {
    frame++;
    controls.update(dt);
    expect(observed).toEqual(expected.filter((at) => at <= frame));
  }
  function key(code, pressed) {
    controls.key(code, pressed);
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
  controls.enabled = false;
  n.position.set(7, 0, 0);
  step(0);
  controls.enabled = true;
  step(0);
  expect(observed).toEqual(expected);
  controls.dispose();
  n.position.x++;
  controls.update(0);
  expect(observed).toEqual(expected);
});
