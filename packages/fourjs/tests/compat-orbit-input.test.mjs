import { OrbitControls } from "../src/compat/addons/controls/OrbitControls.js";
import { TOUCH } from "../src/compat/three.js";
import { PerspectiveCamera } from "../src/compat/cameras.js";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function emit(target, type, props = {}) {
  const event = Object.assign(new Event(type, { cancelable: true }), props);
  target.dispatchEvent(event);
  return event.defaultPrevented;
}
function viewport() {
  return Object.assign(new EventTarget(), {
    clientWidth: 500,
    clientHeight: 400,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 400 }),
    style: {},
    ownerDocument: new EventTarget(),
    setPointerCapture() {},
    releasePointerCapture() {},
  });
}
function orbit(Controls, Camera, y = 4) {
  const eye = new Camera();
  eye.position.set(0, y, 6);
  const c = new Controls(eye, viewport());
  eye.updateMatrixWorld();
  return c;
}
/** Compares the pose after a scenario with the pose r187 controls reached. */
function compare(label, scenario, y) {
  function pose(c) {
    scenario(c, c.domElement, c.domElement.ownerDocument);
    return [
      ...c.object.position.toArray(),
      ...c.target.toArray(),
      c.getPolarAngle(),
      c.getAzimuthalAngle(),
    ];
  }
  const expected = recording(label);
  pose(orbit(OrbitControls, PerspectiveCamera, y)).forEach((n, i) =>
    expect(n).toBeCloseTo(expected[i], 9),
  );
}
const mouse = {
  clientX: 110,
  clientY: 230,
  pointerId: 4,
  button: 0,
  pointerType: "mouse",
};
it("clamps across the azimuth seam, including equivalent angles beyond one turn", () => {
  for (const x of [-4, 4])
    compare(`azimuth seam from ${x}`, (c) => {
      c.minAzimuthAngle = 2.2 - 2 * Math.PI;
      c.maxAzimuthAngle = -2.7 + 2 * Math.PI;
      c.object.position.x = x;
      c.update();
      expect(c.update()).toBe(false);
    });
});
it("connects context, cursor, pan and modifier-key actions to the active viewport", () => {
  compare("viewport input", (c, el, doc) => {
    c.cursorStyle = "auto";
    expect(emit(el, "contextmenu")).toBe(true);
    c.cursorStyle = "grab";
    c.screenSpacePanning = false;
    emit(el, "pointerdown", { ...mouse, shiftKey: true });
    expect(el.style.cursor).toBe("grabbing");
    expect(emit(el, "wheel", { deltaY: 1 })).toBe(false);
    emit(doc, "pointermove", { ...mouse, clientX: 91, clientY: 222 });
    emit(doc, "pointerup", mouse);
    expect(el.style.cursor).toBe("grab");
    c.listenToKeyEvents(el);
    expect(emit(el, "keydown", { code: "Space" })).toBe(false);
    emit(el, "keydown", { code: "ArrowRight", metaKey: true });
    c.enableRotate = false;
    emit(el, "keydown", { code: "ArrowDown", shiftKey: true });
    c.enablePan = false;
    emit(el, "keydown", { code: "ArrowLeft" });
    c.enabled = false;
    expect(emit(el, "contextmenu")).toBe(false);
    expect(emit(el, "keydown", { code: "ArrowRight" })).toBe(false);
    emit(el, "pointerdown", mouse);
    c.dispose();
    expect(el.style.cursor).toBe("auto");
  });
});
it("distinguishes control-key scrolling from trackpad pinch, including page-mode deltas", () => {
  for (const y of [0, 6])
    compare(
      `trackpad from height ${y}`,
      (c, el, doc) => {
        c.zoomToCursor = true;
        c.screenSpacePanning = false;
        const wheel = { ...mouse, ctrlKey: true, deltaMode: 2, deltaY: 1 };
        emit(doc, "keydown", { key: "Shift" });
        emit(doc, "keydown", { key: "Control" });
        emit(el, "wheel", wheel);
        emit(doc, "keyup", { key: "Control" });
        emit(el, "wheel", { ...wheel, deltaY: -0.2 });
        emit(el, "wheel", { ...wheel, deltaY: 0 });
        c.enableZoom = false;
        expect(emit(el, "wheel", wheel)).toBe(false);
      },
      y,
    );
});
it("dollies on middle-button drags and cancels captured gestures", () => {
  for (const zoomToCursor of [true, false])
    compare(`middle button, cursor ${zoomToCursor}`, (c, el, doc) => {
      c.zoomToCursor = zoomToCursor;
      const press = { ...mouse, button: 1 };
      emit(el, "pointerdown", press);
      emit(el, "pointerdown", press);
      emit(doc, "pointermove", { ...press, clientY: 170 });
      emit(doc, "pointermove", { ...press, clientY: 205 });
      emit(el, "pointercancel", press);
      expect(c.state).toBe(-1);
    });
});
it("supports one-finger panning and pauses when three touches are active", () => {
  compare("one-finger pan", (c, el, doc) => {
    c.touches.ONE = TOUCH.PAN;
    const touch = (pointerId, pageX) => ({
      pointerType: "touch",
      pointerId,
      pageX,
      pageY: 250,
    });
    emit(el, "pointerdown", touch(1, 100));
    emit(doc, "pointermove", touch(1, 120));
    emit(el, "pointerdown", touch(2, 210));
    emit(el, "pointerdown", touch(3, 300));
    expect(c.state).toBe(-1);
    emit(doc, "pointermove", touch(1, 115));
    emit(doc, "pointerup", touch(3, 300));
    emit(doc, "pointerup", touch(1, 115));
    emit(doc, "pointermove", touch(2, 205));
    emit(doc, "pointerup", touch(2, 205));
    expect(c.state).toBe(-1);
  });
});
it("leaves disconnected or disabled inputs idle and cleans up an interrupted drag", () => {
  const c = new OrbitControls(new PerspectiveCamera());
  c.cursorStyle = "grab";
  c.pan(10, 20);
  c.disconnect();
  const el = viewport(),
    doc = el.ownerDocument;
  c.connect(el);
  c.mouseButtons.LEFT = null;
  emit(el, "pointerdown", mouse);
  c.mouseButtons.LEFT = 0;
  c.enableRotate = false;
  emit(el, "pointerdown", mouse);
  expect(c.state).toBe(-1);
  for (const action of [null, TOUCH.ROTATE, TOUCH.PAN]) {
    c.touches.ONE = action;
    c.enablePan = false;
    const finger = { ...mouse, pointerType: "touch", pageX: 70, pageY: 80 };
    emit(el, "pointerdown", finger);
    expect(c.state).toBe(-1);
    emit(doc, "pointerup", finger);
  }
  c.enableRotate = true;
  emit(el, "pointerdown", mouse);
  emit(doc, "pointermove", { ...mouse, pointerId: 40 });
  emit(doc, "pointerup", { ...mouse, pointerId: 40 });
  expect(c.state).toBe(0);
  c.enabled = false;
  emit(doc, "pointermove", { ...mouse, clientX: 55 });
  c.dispose();
  expect(c.state).toBe(-1);
});

it("preserves pinch zoom while touch panning is disabled", () => {
  compare("pinch without pan", (c, el, doc) => {
    c.enablePan = false;
    c.touches.ONE = TOUCH.PAN;
    const touch = (pointerId, pageX) => ({
      pointerType: "touch",
      pointerId,
      pageX,
      pageY: 140,
    });
    emit(el, "pointerdown", touch(1, 100));
    emit(doc, "pointermove", touch(1, 110));
    emit(el, "pointerdown", touch(2, 210));
    emit(doc, "pointermove", touch(2, 260));
    expect(c.getDistance()).toBeCloseTo(Math.hypot(4, 6) / 1.5, 10);
    emit(doc, "pointerup", touch(1, 110));
    emit(doc, "pointerup", touch(2, 260));
  });
});
