import { expect, it } from "vitest";
import {
  TransformControls,
  TransformControlsGizmo,
  TransformControlsPlane,
} from "../src/compat/addons/controls/TransformControls.js";
import {
  OrthographicCamera,
  PerspectiveCamera,
} from "../src/compat/cameras.js";
import { Group, Scene } from "../src/compat/object3d.js";
import { Vector3 } from "../src/compat/math.js";
import { recorded } from "../../../tools/reference/recorded.mjs";
const reference = recorded(
  new URL("./transform-gizmo.test.ts", import.meta.url),
);

function fixture(perspective = false) {
  const camera = perspective
    ? new PerspectiveCamera(60, 1)
    : new OrthographicCamera(-1, 1, 1, -1, 0.1, 30);
  camera.position.z = 4;
  const surface = Object.assign(new EventTarget(), {
    style: { touchAction: "pan-x" },
    getBoundingClientRect: () => ({
      left: 10,
      top: 20,
      width: 200,
      height: 200,
    }),
    captured: new Set(),
    setPointerCapture(id) {
      this.captured.add(id);
    },
    releasePointerCapture(id) {
      this.captured.delete(id);
    },
  });
  const controls = new TransformControls(camera, surface);
  const object = new Group(),
    scene = new Scene();
  const helper = controls.getHelper();
  scene.add(object, helper);
  expect(helper.visible).toBe(false);
  controls.attach(object);
  expect(helper.visible).toBe(true);
  const [gizmo, plane] = helper.children;
  expect(gizmo).toBeInstanceOf(TransformControlsGizmo);
  expect(plane).toBeInstanceOf(TransformControlsPlane);
  const fire = (type, x, y, pointerId = 1) =>
    surface.dispatchEvent(
      Object.assign(new Event(type), {
        clientX: 110 + 100 * x,
        clientY: 120 - 100 * y,
        pointerId,
        button: 0,
        pointerType: "mouse",
      }),
    );
  return {
    camera,
    controls,
    object,
    scene,
    helper,
    gizmo,
    plane,
    surface,
    fire,
  };
}

it("matches the recorded r187 gesture sequence and tears down pointer capture", () => {
  const { controls, object, surface, helper, fire } = fixture();
  const events = [];
  for (const type of [
    "axis-changed",
    "dragging-changed",
    "change",
    "mouseDown",
    "mouseUp",
    "objectChange",
  ])
    controls.addEventListener(type, (e) => {
      expect(e.target).toBe(controls);
      if (type.startsWith("mouse")) expect(e.mode).toBe("translate");
      events.push([type, controls.axis, controls.dragging].join("/"));
    });
  fire("pointermove", 0.15, 0);
  fire("pointerdown", 0.15, 0);
  expect(surface.captured.has(1)).toBe(true);
  fire("pointermove", 0.32, 0.3, 2);
  expect(object.position.x).toBe(0);
  fire("pointermove", 0.32, 0.3);
  fire("pointerup", 0.32, 0.3);
  expect(events).toEqual(reference("gesture events"));
  expect(object.position.x).toBeCloseTo(0.17);
  expect(object.position.y).toBe(0);
  expect(surface.captured.size).toBe(0);
  controls.disconnect();
  expect(surface.style.touchAction).toBe("pan-x");
  fire("pointerdown", 0.32, 0);
  expect(controls.dragging).toBe(false);
  controls.connect(surface);
  controls.connect(surface);
  controls.dispose();
  expect(helper.parent).toBeNull();
  expect(controls.object).toBeUndefined();
});

it("supports direct pointer editing, constrained translation, ray layers and the drag plane", () => {
  const { controls: c, object, camera, plane, helper, gizmo } = fixture();
  const ray = c.getRaycaster();
  const p = { x: 0.15, y: 0 };
  ray.layers.disableAll();
  c.pointerHover(p);
  expect(c.axis).toBeNull();
  ray.layers.enableAll();
  c.pointerHover(p);
  expect(c.axis).toBe("X");
  const point = ray.intersectObject(plane)[0].point;
  expect(point.x).toBeCloseTo(0.15);
  expect(point.z).toBeCloseTo(0);
  ray.far = 1;
  expect(ray.intersectObject(plane)).toHaveLength(0);
  ray.far = Infinity;
  ray.set(new Vector3(0, 0, 1), new Vector3(0, 0, 1));
  expect(ray.intersectObject(plane)).toHaveLength(0);
  c.setTranslationSnap(0.25);
  c.maxX = 0.4;
  c.pointerDown({ ...p, button: 1 });
  expect(c.dragging).toBe(false);
  c.pointerDown(p);
  c.pointerHover({ x: 1, y: 1 });
  c.pointerMove({ x: 0.48, y: 0.5, button: 0 });
  expect(object.position.x).toBe(0);
  c.pointerMove({ x: 0.48, y: 0.5 });
  expect(object.position.x).toBeCloseTo(0.25);
  c.pointerMove({ x: 0.9, y: 0.5 });
  expect(object.position.x).toBeCloseTo(0.4);
  c.pointerUp({ x: 0.9, y: 0.5, button: 1 });
  expect(c.dragging).toBe(true);
  c.reset();
  expect(object.position.x).toBeCloseTo(0);
  c.setSize(2);
  expect(() => c.setSize(0)).toThrow(RangeError);
  c.setColors(0xff0000, 0x00ff00, 0x0000ff, 0x00ffff);
  c.pointerHover({ x: 0.3, y: 0 });
  expect(c.axis).toBe("X");
  expect(
    gizmo.pickables.find((p) => p.node.name === "X").node.material.color,
  ).toEqual([0, 1, 1, 1]);
  c.showX = false;
  expect(c.axis).toBeNull();
  c.showX = false;
  expect(gizmo.pickables.some((p) => p.node.name.includes("X"))).toBe(false);
  c.showX = true;
  c.detach();
  expect(helper.visible).toBe(false);
  c.attach(object);
  expect(c.getHelper()).toBe(helper);
  camera.position.z = -4;
  helper.updateMatrixWorld();
  expect(gizmo.pickables).toHaveLength(0);
  c.dispose();
});

it("matches recorded axis visibility and responds to camera, mode and space changes", () => {
  const { controls: c, camera, gizmo, scene } = fixture(true);
  camera.position.set(3, 4, 5);
  camera.lookAt(0, 0, 0);
  for (const mode of ["translate", "rotate", "scale"]) {
    c.setMode(mode);
    expect(c.getMode()).toBe(mode);
    for (const part of ["all", "X", "Y", "Z", "XY", "XZ", "YZ", "E", "XYZE"]) {
      if (part !== "all") c["show" + part] = false;
      scene.updateMatrixWorld();
      expect(
        [...new Set(gizmo.pickables.map((p) => p.node.name))].sort((a, b) =>
          a.localeCompare(b),
        ),
      ).toEqual(reference("handles: " + mode + "/" + part));
      if (part !== "all") c["show" + part] = true;
    }
  }
  c.setSpace("local");
  for (const axis of ["X", "XY", "XZ", "YZ"]) c.axis = axis;
  c.dispose();
});

it("rotates and scales local axes, and respects nested world-space translation", () => {
  const { controls: c, object, scene } = fixture();
  const parent = new Group();
  scene.add(parent);
  parent.add(object);
  parent.scale.set(2, 2, 2);
  c.axis = "X";
  c.pointerDown({ x: 0, y: 0 });
  c.pointerMove({ x: 0.5, y: 0 });
  c.pointerUp();
  expect(object.position.x).toBeCloseTo(0.25);
  object.position.x = 0;
  c.setMode("scale");
  c.setScaleSnap(0.25);
  c.axis = "Y";
  c.pointerDown({ x: 0, y: 0.2 });
  c.pointerMove({ x: 0, y: 0.39, button: -1 });
  c.pointerUp();
  expect(object.scale.y).toBeCloseTo(2);
  c.setMode("rotate");
  c.setRotationSnap(Math.PI / 2);
  c.axis = "Z";
  c.pointerDown({ x: 0.2, y: 0 });
  c.pointerMove({ x: 0, y: 0.2 });
  c.pointerUp();
  expect(object.rotation.z).toBeCloseTo(Math.PI / 2);
  c.dispose();
});

it("cancels a DOM edit on capture loss, disable or detach", () => {
  const { controls: c, surface, fire, object } = fixture();
  for (const reason of [
    "lostpointercapture",
    "pointercancel",
    "enabled",
    "detach",
  ]) {
    fire("pointerdown", 0.15, 0);
    fire("pointermove", 0.45, 0);
    expect(c.dragging).toBe(true);
    if (reason === "enabled") c.enabled = false;
    else if (reason === "detach") c.detach();
    else fire(reason, 0.45, 0);
    expect(c.dragging).toBe(false);
    expect(object.position.x).toBeCloseTo(0);
    expect(surface.captured.size).toBe(0);
    c.enabled = true;
    c.attach(object);
  }
  c.dispose();
});

it("supports headless helper construction and direct disconnect", () => {
  const gizmo = new TransformControlsGizmo();
  gizmo.updateMatrixWorld();
  gizmo.dispose();
  const plane = new TransformControlsPlane();
  plane.updateMatrixWorld();
  const c = new TransformControls(new PerspectiveCamera());
  c.pointerHover({ x: 0, y: 0 });
  c.dispose();
});

it("restores default plane colors when leaving a highlighted handle", () => {
  const { controls: c, gizmo, helper, fire } = fixture();
  c.setColors(0x990000, 0x009900, 0x000099, 0x00ffff);
  const face = gizmo.pickables.find((p) => p.node.name === "XY").node.material;
  const original = [...face.color];
  c.axis = "XY";
  expect(face.color).toEqual([0, 1, 1, 1]);
  c.axis = null;
  expect(face.color).toEqual(original);
  const version = face.version;
  helper.updateMatrixWorld();
  expect(face.version).toBe(version);
  c.axis = "X";
  c.enabled = false;
  c.pointerDown({ x: 0.15, y: 0 });
  fire("pointerdown", 0.15, 0);
  expect(c.dragging).toBe(false);
  c.enabled = true;
  fire("lostpointercapture", 0, 0);
  c.dispose();
});
