import { expect, it } from "vitest";
import * as Three from "three";
import { OrbitControls as ThreeOrbit } from "three/addons/controls/OrbitControls.js";
import { MapControls as ThreeMap } from "three/addons/controls/MapControls.js";
import { PerspectiveCamera } from "@fourjs/scene";
import { OrbitControls, MapControls } from "../src/map-controls.js";
function surface() {
  const doc = new EventTarget();
  return Object.assign(new EventTarget(), {
    style: {},
    clientWidth: 400,
    clientHeight: 200,
    ownerDocument: doc,
    getRootNode: () => doc,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }),
    setPointerCapture() {},
    releasePointerCapture() {},
  });
}
it.each([false, true])(
  "matches r187 default and remapped drag, pinch and touch transitions (orbit=%s)",
  (orbit) => {
    const c = new PerspectiveCamera({ fieldOfView: Math.PI / 3, aspect: 2 }),
      r = new Three.PerspectiveCamera(60, 2);
    c.position.set(2, 5, 8);
    r.position.set(2, 5, 8);
    const s = surface(),
      rs = surface();
    const controls = new (orbit ? OrbitControls : MapControls)(c, undefined, s),
      ref = new (orbit ? ThreeOrbit : ThreeMap)(r, rs);
    function send(
      type,
      x,
      y,
      button = 0,
      id = 1,
      touch = false,
      shiftKey = false,
    ) {
      r.updateMatrixWorld();
      const event = () =>
        Object.assign(new Event(type), {
          clientX: x,
          clientY: y,
          pageX: x,
          pageY: y,
          button,
          pointerId: id,
          pointerType: touch ? "touch" : "mouse",
          shiftKey,
        });
      s.dispatchEvent(event());
      (type === "pointerdown" ? rs : rs.ownerDocument).dispatchEvent(event());
      for (const k of ["x", "y", "z"]) {
        expect(c.position[k]).toBeCloseTo(r.position[k], 7);
        expect(controls.target[k]).toBeCloseTo(ref.target[k], 7);
      }
    }
    function drag(button, shift = false) {
      send("pointerdown", 200, 100, button, 1, false, shift);
      send("pointermove", 207, 104, button, 1, false, shift);
      send("pointerup", 207, 104, button);
    }
    for (const b of [0, 1, 2]) drag(b);
    drag(0, true);
    function touch() {
      send("pointerdown", 150, 90, 0, 1, true);
      send("pointermove", 160, 95, 0, 1, true);
      send("pointerdown", 245, 115, 0, 2, true);
      send("pointermove", 258, 125, 0, 2, true);
      send("pointermove", 155, 94, 0, 1, true);
      send("pointerup", 258, 125, 0, 2, true);
      send("pointermove", 158, 93, 0, 1, true);
      send("pointerup", 158, 93, 0, 1, true);
    }
    touch();
    controls.mouseButtons = ["zoom", null, "rotate"];
    ref.mouseButtons = {
      LEFT: Three.MOUSE.DOLLY,
      MIDDLE: -1,
      RIGHT: Three.MOUSE.ROTATE,
    };
    controls.touches = { one: "pan", two: "zoom-pan" };
    ref.touches = { ONE: Three.TOUCH.PAN, TWO: Three.TOUCH.DOLLY_PAN };
    for (const b of [0, 1, 2]) drag(b);
    touch();
  },
);
