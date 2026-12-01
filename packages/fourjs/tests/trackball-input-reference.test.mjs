import { expect, it, vi, afterEach } from "vitest";
import * as Three from "three";
import { TrackballControls as Reference } from "three/addons/controls/TrackballControls.js";
import { OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { TrackballControls } from "../src/trackball-controls.js";
afterEach(() => vi.unstubAllGlobals());
it.each([true, false])(
  "matches trackball mouse, keyboard, damping and wheel (orthographic=%s)",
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
    function frame() {
      n.update();
      ref.update();
      for (const k of ["x", "y", "z"]) {
        expect(c.position[k]).toBeCloseTo(r.position[k], 8);
        expect(n.up[k]).toBeCloseTo(r.up[k], 8);
        expect(n.target[k]).toBeCloseTo(ref.target[k], 8);
      }
      expect(c.zoom).toBeCloseTo(r.zoom, 8);
    }
    function pointer(type, x, y, button) {
      const e = () =>
        Object.assign(new Event(type), {
          pointerId: 1,
          pointerType: "mouse",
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
    n.dispose();
    ref.dispose();
  },
);
