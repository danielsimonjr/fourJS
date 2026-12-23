import { expect, it } from "vitest";
import { OrbitControls } from "../src/compat/addons/controls/OrbitControls.js";
import {
  PerspectiveCamera,
  OrthographicCamera,
} from "../src/compat/cameras.js";
import { TOUCH } from "../src/compat/three.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function compare(a, b) {
  for (const field of ["getDistance", "getAzimuthalAngle", "getPolarAngle"])
    expect(a[field]()).toBeCloseTo(b[field], 10);
  expect(a.object.zoom).toBeCloseTo(b.zoom, 11);
  for (const field of ["position", "quaternion"])
    a.object[field]
      .toArray()
      .forEach((v, i) => expect(v).toBeCloseTo(b[field][i], 10));
  a.target.toArray().forEach((v, i) => expect(v).toBeCloseTo(b.target[i], 10));
}
function viewport() {
  return Object.assign(new EventTarget(), {
    clientWidth: 720,
    getBoundingClientRect() {
      return { width: 720, height: 480, left: 10, top: 20 };
    },
    clientHeight: 480,
    style: { touchAction: "" },
    ownerDocument: new EventTarget(),
    setPointerCapture() {},
    releasePointerCapture() {},
  });
}
function emit(surface, name, data) {
  const event = Object.assign(new Event(name, { cancelable: true }), data);
  surface.dispatchEvent(event);
  return event.defaultPrevented;
}
it("tracks external camera and target edits, non-Y up, angular and radius limits, damping and reset", () => {
  const r187 = recording.inOrder("external edits");
  const camera = new PerspectiveCamera();
  camera.position.set(4, 3, 5);
  camera.up.set(0, 0, 1);
  const actual = new OrbitControls(camera);
  compare(actual, r187("state"));
  actual.target.set(2, 1, 1);
  actual.cursor.set(0, 0, 1);
  actual.maxTargetRadius = 1;
  actual.minDistance = 2;
  actual.maxDistance = 5;
  actual.minAzimuthAngle = -0.3;
  actual.maxAzimuthAngle = 1.3;
  actual.minPolarAngle = 0.4;
  actual.maxPolarAngle = 2.7;
  actual.update();
  actual.saveState();
  compare(actual, r187("state"));
  actual.rotateLeft(0.42);
  actual.rotateUp(0.2);
  actual.dollyIn(0.1);
  compare(actual, r187("state"));
  actual.reset();
  compare(actual, r187("state"));
  actual.autoRotate = true;
  actual.enableDamping = true;
  actual.dampingFactor = 0.2;
  actual.object.position.y += 0.3;
  actual.rotateUp(-0.2);
  for (const dt of [0.01, 0.02, 0.5, 1]) {
    expect(actual.update(dt)).toBe(r187("update"));
    compare(actual, r187("state"));
  }
});

it("matches orthographic dolly limits, key pan and saving a zoomed view", () => {
  const r187 = recording.inOrder("orthographic");
  const camera = new OrthographicCamera(-3, 3, 2, -2);
  camera.position.z = 7;
  const actual = new OrbitControls(camera, viewport());
  actual.minZoom = 0.5;
  actual.maxZoom = 2;
  actual.dollyIn(0.2);
  actual.saveState();
  actual.pan(80, -45);
  actual.listenToKeyEvents(actual.domElement);
  expect(emit(actual.domElement, "keydown", { code: "ArrowLeft" })).toBe(true);
  actual.stopListenToKeyEvents();
  compare(actual, r187("state"));
  actual.dollyOut(0.1);
  compare(actual, r187("state"));
  actual.reset();
  compare(actual, r187("state"));
  actual.dispose();
});

it("connects, dispatches drag and wheel events in order, then detaches on disposal", () => {
  const r187 = recording.inOrder("drag and wheel");
  const camera = new PerspectiveCamera();
  camera.position.z = 5;
  const actual = new OrbitControls(camera);
  function interact(controls) {
    const surface = viewport(),
      log = [];
    controls.connect(surface);
    expect(surface.style.touchAction).toBe("none");
    for (const name of ["start", "end", "change"])
      controls.addEventListener(name, (event) => log.push(event.type));
    const pointer = {
      pointerId: 12,
      pointerType: "mouse",
      button: 0,
      clientX: 30,
      clientY: 20,
    };
    emit(surface, "pointerdown", pointer);
    emit(surface.ownerDocument, "pointermove", {
      ...pointer,
      clientX: 62,
      clientY: 36,
    });
    emit(surface.ownerDocument, "pointerup", pointer);
    expect(emit(surface, "wheel", { deltaY: -120, deltaMode: 0 })).toBe(true);
    controls.disconnect();
    expect(surface.style.touchAction).toBe("");
    controls.connect(surface);
    controls.dispose();
    expect(emit(surface, "wheel", { deltaY: 100, deltaMode: 0 })).toBe(false);
    return log;
  }
  const log = interact(actual);
  expect(log).toEqual(r187("events"));
  expect(log).toEqual(["start", "change", "end", "start", "change", "end"]);
  compare(actual, r187("state"));
});

it("dollies about a wheel cursor in both projection modes", () => {
  const r187 = recording.inOrder("wheel cursor");
  for (const camera of [
    new PerspectiveCamera(60, 1.5),
    new OrthographicCamera(-3, 3, 2, -2),
  ]) {
    camera.position.set(1, 3, 6);
    const actual = new OrbitControls(camera, viewport());
    actual.object.updateMatrixWorld();
    actual.zoomToCursor = true;
    emit(actual.domElement, "wheel", {
      clientX: 101,
      clientY: 374,
      deltaMode: 1,
      deltaY: -8,
    });
    compare(actual, r187("state"));
  }
});

it("combines pinch with pan or rotation and resumes single-touch drags", () => {
  const r187 = recording.inOrder("pinch");
  for (const action of [TOUCH.DOLLY_PAN, TOUCH.DOLLY_ROTATE]) {
    const camera = new PerspectiveCamera();
    camera.position.z = 5;
    const actual = new OrbitControls(camera, viewport());
    const el = actual.domElement,
      doc = el.ownerDocument;
    actual.touches.TWO = action;
    const point = (pointerId, pageX, pageY) => ({
      pointerId,
      pointerType: "touch",
      pageX,
      pageY,
    });
    emit(el, "pointerdown", point(1, 80, 120));
    emit(el, "pointerdown", point(2, 180, 150));
    emit(doc, "pointermove", point(2, 200, 172));
    emit(doc, "pointermove", point(1, 68, 129));
    emit(doc, "pointerup", point(2, 200, 172));
    emit(doc, "pointermove", point(1, 75, 115));
    emit(doc, "pointerup", point(1, 75, 115));
    expect(actual.state).toBe(-1);
    compare(actual, r187("state"));
  }
});
