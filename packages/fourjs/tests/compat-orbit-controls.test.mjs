import { expect, it } from "vitest";
import * as THREE from "three";
import { OrbitControls as Reference } from "three/addons/controls/OrbitControls.js";
import { OrbitControls } from "../src/compat/addons/controls/OrbitControls.js";
import {
  PerspectiveCamera,
  OrthographicCamera,
} from "../src/compat/cameras.js";

function compare(a, b) {
  for (const field of ["getDistance", "getAzimuthalAngle", "getPolarAngle"])
    expect(a[field]()).toBeCloseTo(b[field](), 10);
  expect(a.object.zoom).toBeCloseTo(b.object.zoom, 11);
  for (const field of ["position", "quaternion"])
    a.object[field]
      .toArray()
      .forEach((v, i) =>
        expect(v).toBeCloseTo(b.object[field].toArray()[i], 10),
      );
  a.target
    .toArray()
    .forEach((v, i) => expect(v).toBeCloseTo(b.target.toArray()[i], 10));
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
  const camera = new PerspectiveCamera(),
    other = new THREE.PerspectiveCamera();
  for (const c of [camera, other]) {
    c.position.set(4, 3, 5);
    c.up.set(0, 0, 1);
  }
  const ref = new Reference(other),
    actual = new OrbitControls(camera);
  compare(actual, ref);
  for (const c of [ref, actual]) {
    c.target.set(2, 1, 1);
    c.cursor.set(0, 0, 1);
    c.maxTargetRadius = 1;
    c.minDistance = 2;
    c.maxDistance = 5;
    c.minAzimuthAngle = -0.3;
    c.maxAzimuthAngle = 1.3;
    c.minPolarAngle = 0.4;
    c.maxPolarAngle = 2.7;
    c.update();
    c.saveState();
  }
  compare(actual, ref);
  ref.rotateLeft(0.42);
  actual.rotateLeft(0.42);
  ref.rotateUp(0.2);
  actual.rotateUp(0.2);
  ref.dollyIn(0.1);
  actual.dollyIn(0.1);
  compare(actual, ref);
  ref.reset();
  actual.reset();
  compare(actual, ref);
  for (const c of [ref, actual]) {
    c.autoRotate = true;
    c.enableDamping = true;
    c.dampingFactor = 0.2;
    c.object.position.y += 0.3;
    c.rotateUp(-0.2);
  }
  for (const dt of [0.01, 0.02, 0.5, 1]) {
    expect(actual.update(dt)).toBe(ref.update(dt));
    compare(actual, ref);
  }
});

it("matches orthographic dolly limits, key pan and saving a zoomed view", () => {
  const camera = new OrthographicCamera(-3, 3, 2, -2),
    other = new THREE.OrthographicCamera(-3, 3, 2, -2);
  camera.position.z = other.position.z = 7;
  const ref = new Reference(other, viewport()),
    actual = new OrbitControls(camera, viewport());
  for (const controls of [actual, ref]) {
    controls.minZoom = 0.5;
    controls.maxZoom = 2;
    controls.dollyIn(0.2);
    controls.saveState();
    controls.pan(80, -45);
    controls.listenToKeyEvents(controls.domElement);
    expect(emit(controls.domElement, "keydown", { code: "ArrowLeft" })).toBe(
      true,
    );
    controls.stopListenToKeyEvents();
  }
  compare(actual, ref);
  ref.dollyOut(0.1);
  actual.dollyOut(0.1);
  compare(actual, ref);
  ref.reset();
  actual.reset();
  compare(actual, ref);
  ref.dispose();
  actual.dispose();
});

it("connects, dispatches drag and wheel events in order, then detaches on disposal", () => {
  const camera = new PerspectiveCamera(),
    other = new THREE.PerspectiveCamera();
  camera.position.z = other.position.z = 5;
  const ref = new Reference(other),
    actual = new OrbitControls(camera);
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
  expect(log).toEqual(interact(ref));
  expect(log).toEqual(["start", "change", "end", "start", "change", "end"]);
  compare(actual, ref);
});

it("dollies about a wheel cursor in both projection modes", () => {
  for (const [camera, other] of [
    [new PerspectiveCamera(60, 1.5), new THREE.PerspectiveCamera(60, 1.5)],
    [
      new OrthographicCamera(-3, 3, 2, -2),
      new THREE.OrthographicCamera(-3, 3, 2, -2),
    ],
  ]) {
    for (const c of [camera, other]) c.position.set(1, 3, 6);
    const actual = new OrbitControls(camera, viewport()),
      ref = new Reference(other, viewport());
    for (const c of [actual, ref]) {
      c.object.updateMatrixWorld();
      c.zoomToCursor = true;
      emit(c.domElement, "wheel", {
        clientX: 101,
        clientY: 374,
        deltaMode: 1,
        deltaY: -8,
      });
    }
    compare(actual, ref);
  }
});

it("combines pinch with pan or rotation and resumes single-touch drags", () => {
  for (const action of [THREE.TOUCH.DOLLY_PAN, THREE.TOUCH.DOLLY_ROTATE]) {
    const camera = new PerspectiveCamera(),
      other = new THREE.PerspectiveCamera();
    camera.position.z = other.position.z = 5;
    const actual = new OrbitControls(camera, viewport()),
      ref = new Reference(other, viewport());
    for (const c of [actual, ref]) {
      const el = c.domElement,
        doc = el.ownerDocument;
      c.touches.TWO = action;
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
      expect(c.state).toBe(-1);
    }
    compare(actual, ref);
  }
});
