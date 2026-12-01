import { expect, it } from "vitest";
import * as Three from "three";
import { MapControls as Reference } from "three/addons/controls/MapControls.js";
import { OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { MapControls } from "../src/map-controls.js";

it.each([true, false])(
  "navigates a map like r187 with the keyboard (ortho=%s)",
  (ortho) => {
    const native = ortho
      ? new OrthographicCamera({ left: -4, right: 4, top: 2, bottom: -2 })
      : new PerspectiveCamera({ fieldOfView: Math.PI / 3 });
    const camera = ortho
      ? new Three.OrthographicCamera(-4, 4, 2, -2)
      : new Three.PerspectiveCamera(60, 2);
    for (const c of [native, camera]) c.position.set(2, 5, 7);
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
    const controls = new MapControls(native, undefined, surface),
      reference = new Reference(camera, surface);
    const keys = new EventTarget(),
      other = new EventTarget();
    controls.listenToKeyEvents(other);
    controls.listenToKeyEvents(keys);
    reference.listenToKeyEvents(keys);
    function press(target, code, modifier) {
      const event = Object.assign(new Event("keydown", { cancelable: true }), {
        code,
        [modifier]: true,
      });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    }
    expect(press(other, "ArrowUp")).toBe(false);
    controls.keyPanSpeed = reference.keyPanSpeed = 12;
    controls.keyRotateSpeed = reference.keyRotateSpeed = 2;
    controls.panSpeed = reference.panSpeed = 0.3;
    for (const screen of [true, false]) {
      controls.screenSpacePanning = reference.screenSpacePanning = screen;
      for (const modifier of ["", "ctrlKey", "shiftKey", "metaKey"])
        for (const code of [
          "ArrowLeft",
          "ArrowUp",
          "ArrowRight",
          "ArrowDown",
        ]) {
          camera.updateMatrixWorld();
          expect(press(keys, code, modifier)).toBe(true);
          for (const k of ["x", "y", "z"]) {
            expect(native.position[k]).toBeCloseTo(camera.position[k], 9);
            expect(controls.target[k]).toBeCloseTo(reference.target[k], 9);
          }
        }
    }
    reference.stopListenToKeyEvents();
    expect(press(keys, "KeyW")).toBe(false);
    controls.enabled = false;
    expect(press(keys, "ArrowUp")).toBe(false);
    controls.enabled = true;
    controls.dispose();
    expect(press(keys, "ArrowUp")).toBe(false);
  },
);

it("gates pan, orbit and wheel independently like r187", () => {
  const c = new PerspectiveCamera({ fieldOfView: Math.PI / 3 }),
    r = new Three.PerspectiveCamera(60, 2);
  c.position.set(0, 4, 8);
  r.position.set(0, 4, 8);
  const surface = Object.assign(new EventTarget(), {
    style: {},
    clientWidth: 400,
    clientHeight: 200,
    ownerDocument: new EventTarget(),
    getRootNode: () => new EventTarget(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }),
  });
  const n = new MapControls(c, undefined, surface),
    ref = new Reference(r, surface),
    keys = new EventTarget();
  n.listenToKeyEvents(keys);
  ref.listenToKeyEvents(keys);
  for (const active of ["enablePan", "enableRotate", "enableZoom"]) {
    for (const k of ["enablePan", "enableRotate", "enableZoom"])
      n[k] = ref[k] = k === active;
    for (const [type, fields] of [
      ["keydown", { code: "ArrowUp" }],
      ["keydown", { code: "ArrowLeft", shiftKey: true }],
      ["wheel", { deltaMode: 0, deltaY: -125, clientX: 200, clientY: 100 }],
    ]) {
      r.updateMatrixWorld();
      (type === "wheel" ? surface : keys).dispatchEvent(
        Object.assign(new Event(type, { cancelable: true }), fields),
      );
      for (const k of ["x", "y", "z"]) {
        expect(c.position[k]).toBeCloseTo(r.position[k], 8);
        expect(n.target[k]).toBeCloseTo(ref.target[k], 8);
      }
    }
  }
});
