import { expect, it, vi, afterEach } from "vitest";
import * as Three from "three";
import { TrackballControls as Reference } from "three/addons/controls/TrackballControls.js";
import { OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { TrackballControls } from "../src/trackball-controls.js";
afterEach(() => vi.unstubAllGlobals());
it.each([true, false])(
  "matches trackball mouse, keyboard, wheel, touch and damped frames (orthographic=%s)",
  (ortho) => {
    const win = Object.assign(new EventTarget(), {
      pageXOffset: 0,
      pageYOffset: 0,
    });
    vi.stubGlobal("window", win);
    const make = () =>
      Object.assign(new EventTarget(), {
        style: {},
        clientWidth: 320,
        ownerDocument: Object.assign(new EventTarget(), {
          documentElement: { clientLeft: 0, clientTop: 0 },
        }),
        getBoundingClientRect: () => ({
          left: 0,
          top: 0,
          width: 320,
          height: 180,
        }),
        setPointerCapture() {},
        releasePointerCapture() {},
      });
    const s = make(),
      rs = make();
    const c = ortho
        ? new OrthographicCamera({ left: -4, right: 4, top: 2, bottom: -2 })
        : new PerspectiveCamera(),
      r = ortho
        ? new Three.OrthographicCamera(-4, 4, 2, -2)
        : new Three.PerspectiveCamera();
    c.position.set(2, 3, 8);
    r.position.set(2, 3, 8);
    const n = new TrackballControls(c, s, win),
      ref = new Reference(r, rs);
    function frame(label = "camera gesture") {
      n.update();
      ref.update();
      for (const k of ["x", "y", "z"]) {
        expect(c.position[k], label + "/position/" + k).toBeCloseTo(
          r.position[k],
          8,
        );
        expect(n.up[k], label + "/up/" + k).toBeCloseTo(r.up[k], 8);
        expect(n.target[k], label + "/target/" + k).toBeCloseTo(
          ref.target[k],
          8,
        );
      }
      expect(c.zoom).toBeCloseTo(r.zoom, 8);
      expect(
        Math.abs(
          c.rotation.x * r.quaternion.x +
            c.rotation.y * r.quaternion.y +
            c.rotation.z * r.quaternion.z +
            c.rotation.w * r.quaternion.w,
        ),
      ).toBeCloseTo(1, 8);
    }
    function pointer(type, x, y, button, id = 1, touch = false) {
      const e = () =>
        Object.assign(new Event(type), {
          pointerId: id,
          pointerType: touch ? "touch" : "mouse",
          button,
          clientX: x,
          clientY: y,
          pageX: x,
          pageY: y,
        });
      s.dispatchEvent(e());
      (type === "pointerdown" ? rs : rs.ownerDocument).dispatchEvent(e());
    }
    for (const staticMoving of [true, false]) {
      n.staticMoving = ref.staticMoving = staticMoving;
      for (const [button, key] of [
        [0, ""],
        [1, ""],
        [2, ""],
        [0, "KeyD"],
        [0, "KeyS"],
        [2, "KeyA"],
      ]) {
        if (key)
          win.dispatchEvent(Object.assign(new Event("keydown"), { code: key }));
        pointer("pointerdown", 80, 70, button);
        pointer("pointermove", 97, 79, button);
        frame();
        pointer("pointermove", 104, 89, button);
        frame();
        pointer("pointerup", 104, 89, button);
        frame();
        frame();
        if (key)
          win.dispatchEvent(Object.assign(new Event("keyup"), { code: key }));
      }
      for (const deltaMode of [0, 1, 2]) {
        for (const surface of [s, rs])
          surface.dispatchEvent(
            Object.assign(new Event("wheel", { cancelable: true }), {
              deltaMode,
              deltaY: -3,
            }),
          );
        frame();
        frame();
      }
    }
    for (const roll of [false, true]) {
      n.multiTouchRoll = ref.multiTouchRoll = roll;
      n.rollSpeed = ref.rollSpeed = 1.7;
      pointer("pointerdown", 230, 100, 0, 11, true);
      pointer("pointermove", 234, 99, 0, 11, true);
      frame();
      pointer("pointerdown", 120, 101, 0, 23, true);
      frame();
      for (const [id, x, y] of [
        [23, 113, 96],
        [11, 235, 104],
        [23, 125, 111],
      ]) {
        pointer("pointermove", x, y, 0, id, true);
        frame();
      }
      pointer("pointerup", 125, 111, 0, 23, true);
      frame();
      pointer("pointermove", 240, 113, 0, 11, true);
      frame();
      pointer("pointerup", 240, 113, 0, 11, true);
      frame();
      frame();
      for (const staticMoving of [true, false]) {
        n.staticMoving = ref.staticMoving = staticMoving;
        for (const [event, id, x, y] of [
          ["pointerdown", 11, 211, 98],
          ["pointerdown", 23, 108, 92],
          ["pointermove", 23, 117, 100],
          ["pointerdown", 37, 133, 41],
          ["pointermove", 37, 151, 68],
          ["pointerdown", 41, 233, 55],
          ["pointermove", 41, 228, 82],
          ["pointermove", 11, 214, 109],
          ["pointerup", 23, 117, 100],
          ["pointermove", 37, 142, 81],
          ["pointerup", 41, 228, 82],
          ["pointermove", 11, 223, 111],
          ["pointerup", 11, 223, 111],
          ["pointermove", 37, 150, 86],
          ["pointerup", 37, 150, 86],
        ]) {
          pointer(event, x, y, 0, id, true);
          frame([event, id, x, y, staticMoving, roll].join("/"));
        }
      }
    }
    n.dispose();
    ref.dispose();
  },
);
