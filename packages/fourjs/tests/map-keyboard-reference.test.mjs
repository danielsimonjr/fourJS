import { expect, it } from "vitest";
import { OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { MapControls } from "../src/map-controls.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each([true, false])(
  "navigates a map like r187 with the keyboard (ortho=%s)",
  (ortho) => {
    const r187 = recording.inOrder(`keyboard ortho=${ortho}`);
    const native = ortho
      ? new OrthographicCamera({ left: -4, right: 4, top: 2, bottom: -2 })
      : new PerspectiveCamera({ fieldOfView: Math.PI / 3 });
    native.position.set(2, 5, 7);
    const surface = Object.assign(new EventTarget(), {
      style: {},
      ownerDocument: new EventTarget(),
      clientWidth: 400,
      clientHeight: 200,
      getRootNode: () => new EventTarget(),
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 400,
        height: 200,
      }),
    });
    const controls = new MapControls(native, undefined, surface);
    const keys = new EventTarget(),
      other = new EventTarget();
    controls.listenToKeyEvents(other);
    controls.listenToKeyEvents(keys);
    function press(target, code, modifier) {
      const event = Object.assign(new Event("keydown", { cancelable: true }), {
        code,
        [modifier]: true,
      });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    }
    expect(press(other, "ArrowUp")).toBe(false);
    controls.keyPanSpeed = 12;
    controls.keyRotateSpeed = 2;
    controls.panSpeed = 0.3;
    for (const screen of [true, false]) {
      controls.screenSpacePanning = screen;
      for (const modifier of ["", "ctrlKey", "shiftKey", "metaKey"])
        for (const code of [
          "ArrowLeft",
          "ArrowUp",
          "ArrowRight",
          "ArrowDown",
        ]) {
          expect(press(keys, code, modifier)).toBe(true);
          const { position, target } = r187("view");
          for (const [i, k] of ["x", "y", "z"].entries()) {
            expect(native.position[k]).toBeCloseTo(position[i], 9);
            expect(controls.target[k]).toBeCloseTo(target[i], 9);
          }
        }
    }
    expect(press(keys, "KeyW")).toBe(false);
    controls.enabled = false;
    expect(press(keys, "ArrowUp")).toBe(false);
    controls.enabled = true;
    controls.dispose();
    expect(press(keys, "ArrowUp")).toBe(false);
  },
);

it("gates pan, orbit and wheel independently like r187", () => {
  const r187 = recording.inOrder("independent gates");
  const c = new PerspectiveCamera({ fieldOfView: Math.PI / 3 });
  c.position.set(0, 4, 8);
  const surface = Object.assign(new EventTarget(), {
    style: {},
    clientWidth: 400,
    clientHeight: 200,
    ownerDocument: new EventTarget(),
    getRootNode: () => new EventTarget(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }),
  });
  const n = new MapControls(c, undefined, surface),
    keys = new EventTarget();
  n.listenToKeyEvents(keys);
  for (const active of ["enablePan", "enableRotate", "enableZoom"]) {
    for (const k of ["enablePan", "enableRotate", "enableZoom"])
      n[k] = k === active;
    for (const [type, fields] of [
      ["keydown", { code: "ArrowUp" }],
      ["keydown", { code: "ArrowLeft", shiftKey: true }],
      ["wheel", { deltaMode: 0, deltaY: -125, clientX: 200, clientY: 100 }],
    ]) {
      (type === "wheel" ? surface : keys).dispatchEvent(
        Object.assign(new Event(type, { cancelable: true }), fields),
      );
      const { position, target } = r187("view");
      for (const [i, k] of ["x", "y", "z"].entries()) {
        expect(c.position[k]).toBeCloseTo(position[i], 8);
        expect(n.target[k]).toBeCloseTo(target[i], 8);
      }
    }
  }
});
