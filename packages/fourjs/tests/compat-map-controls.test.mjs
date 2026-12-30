import { expect, it } from "vitest";
import { MapControls } from "../src/compat/addons/controls/MapControls.js";
import { OrbitControls } from "../src/compat/addons/controls/OrbitControls.js";
import { PerspectiveCamera } from "../src/compat/cameras.js";
import { MOUSE, TOUCH } from "../src/compat/constants.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

it("replays the recorded r187 ground pan, mouse remapping and touch transitions", () => {
  const reference = recorded(
    new URL("./orbit-gesture-reference.test.mjs", import.meta.url),
  ).inOrder("drag and touch orbit=false");
  const camera = new PerspectiveCamera(60, 2);
  camera.position.set(2, 5, 8);
  const doc = new EventTarget();
  const surface = Object.assign(new EventTarget(), {
    style: {},
    ownerDocument: doc,
    clientHeight: 200,
    clientWidth: 400,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }),
  });
  const controls = new MapControls(camera, surface);
  expect(controls).toBeInstanceOf(OrbitControls);
  expect(controls.screenSpacePanning).toBe(false);
  function send(type, x, y, button = 0, pointerId = 0, shiftKey = false) {
    camera.updateMatrixWorld();
    const target = type === "pointerdown" ? surface : doc;
    target.dispatchEvent(
      Object.assign(new Event(type), {
        clientX: x,
        clientY: y,
        pageX: x,
        pageY: y,
        button,
        pointerId,
        pointerType: pointerId ? "touch" : "mouse",
        shiftKey,
      }),
    );
    const { position, target: aim } = reference("view");
    camera.position
      .toArray()
      .forEach((n, i) => expect(n).toBeCloseTo(position[i], 7));
    controls.target
      .toArray()
      .forEach((n, i) => expect(n).toBeCloseTo(aim[i], 7));
  }
  function drag(b, shift = false) {
    send("pointerdown", 200, 100, b, 0, shift);
    send("pointermove", 207, 104, b, 0, shift);
    send("pointerup", 207, 104, b);
  }
  function touch() {
    for (const [action, x, y, id] of [
      ["down", 150, 90, 1],
      ["move", 160, 95, 1],
      ["down", 245, 115, 2],
      ["move", 258, 125, 2],
      ["move", 155, 94, 1],
      ["up", 258, 125, 2],
      ["move", 158, 93, 1],
      ["up", 158, 93, 1],
    ])
      send("pointer" + action, x, y, 0, id);
  }
  for (const b of [0, 1, 2]) drag(b);
  drag(0, true);
  touch();
  controls.mouseButtons = {
    LEFT: MOUSE.DOLLY,
    MIDDLE: null,
    RIGHT: MOUSE.ROTATE,
  };
  controls.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_PAN };
  for (const b of [0, 1, 2]) drag(b);
  touch();
  controls.dispose();
});

it("ignores drags with no ground intersection or no visible surface", () => {
  const camera = new PerspectiveCamera();
  camera.position.set(0, 0, 8);
  let width = 400;
  const doc = new EventTarget();
  const surface = Object.assign(new EventTarget(), {
    style: {},
    ownerDocument: doc,
    clientHeight: 200,
    clientWidth: 400,
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height: 200 }),
  });
  const controls = new MapControls(camera, surface);
  function drag(y) {
    for (const [type, x] of [
      ["pointerdown", 200],
      ["pointermove", 220],
      ["pointerup", 220],
    ]) {
      (type === "pointerdown" ? surface : doc).dispatchEvent(
        Object.assign(new Event(type), {
          clientX: x,
          clientY: y,
          pointerId: 1,
          button: 0,
          pointerType: "mouse",
        }),
      );
    }
  }
  drag(100);
  camera.position.y = 0.5;
  controls.update();
  drag(0);
  width = 0;
  drag(120);
  expect(controls.target.toArray()).toEqual([0, 0, 0]);
  controls.dispose();
});
