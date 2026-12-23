import { expect, it, vi, afterEach } from "vitest";
import { OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { TrackballControls } from "../src/trackball-controls.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

afterEach(() => vi.unstubAllGlobals());
it.each([true, false])(
  "matches trackball mouse, keyboard, wheel, touch and damped frames (orthographic=%s)",
  (ortho) => {
    const r187 = recording.inOrder(
      `trackball mouse, keyboard, wheel, touch ${ortho}`,
    );

    const win = Object.assign(new EventTarget(), {
      pageXOffset: 0,
      pageYOffset: 0,
    });
    vi.stubGlobal("window", win);
    const s = Object.assign(new EventTarget(), {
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
    const c = ortho
      ? new OrthographicCamera({ left: -4, right: 4, top: 2, bottom: -2 })
      : new PerspectiveCamera();
    c.position.set(2, 3, 8);
    const n = new TrackballControls(c, s, win);
    function frame(label = "camera gesture") {
      n.update();
      for (const k of ["x", "y", "z"]) {
        expect(c.position[k], label + "/position/" + k).toBeCloseTo(
          r187("position"),
          8,
        );
        expect(n.up[k], label + "/up/" + k).toBeCloseTo(r187("up"), 8);
        expect(n.target[k], label + "/target/" + k).toBeCloseTo(
          r187("target"),
          8,
        );
      }
      expect(c.zoom).toBeCloseTo(r187("zoom"), 8);
      expect(
        Math.abs(
          c.rotation.x * r187("quaternion.x") +
            c.rotation.y * r187("quaternion.y") +
            c.rotation.z * r187("quaternion.z") +
            c.rotation.w * r187("quaternion.w"),
        ),
      ).toBeCloseTo(1, 8);
    }
    function pointer(type, x, y, button, id = 1, touch = false) {
      const event = Object.assign(new Event(type), {
        pointerId: id,
        pointerType: touch ? "touch" : "mouse",
        button,
        clientX: x,
        clientY: y,
        pageX: x,
        pageY: y,
      });
      s.dispatchEvent(event);
    }
    for (const staticMoving of [true, false]) {
      n.staticMoving = staticMoving;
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
        s.dispatchEvent(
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
      n.multiTouchRoll = roll;
      n.rollSpeed = 1.7;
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
        n.staticMoving = staticMoving;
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
  },
);
