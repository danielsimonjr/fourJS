import { expect, it } from "vitest";
import * as Three from "three";
import { OrbitControls as ThreeOrbit } from "three/addons/controls/OrbitControls.js";
import { MapControls as ThreeMap } from "three/addons/controls/MapControls.js";
import { PerspectiveCamera, OrthographicCamera } from "@fourjs/scene";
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

it("matches idle orbit speed and target limits through input and variable frame intervals", () => {
  const c = new PerspectiveCamera({ fieldOfView: Math.PI / 3, aspect: 2 }),
    r = new Three.PerspectiveCamera(60, 2);
  c.position.set(2, 5, 8);
  r.position.set(2, 5, 8);
  const s = surface(),
    rs = surface(),
    n = new OrbitControls(c, undefined, s),
    ref = new ThreeOrbit(r, rs);
  n.autoRotate = ref.autoRotate = true;
  n.autoRotateSpeed = ref.autoRotateSpeed = -1.5;
  function check(dt) {
    n.update(dt);
    ref.update(dt);
    r.updateMatrixWorld();
    for (const k of ["x", "y", "z"]) {
      expect(c.position[k]).toBeCloseTo(r.position[k], 9);
      expect(n.target[k]).toBeCloseTo(ref.target[k], 9);
    }
  }
  for (const dt of [undefined, 0, 0.016, 0.1, 0.25]) check(dt);
  function pointer(type) {
    const e = () =>
      Object.assign(new Event(type), {
        clientX: 200,
        clientY: 100,
        pageX: 200,
        pageY: 100,
        pointerId: 1,
        pointerType: "mouse",
        button: 0,
      });
    s.dispatchEvent(e());
    (type === "pointerdown" ? rs : rs.ownerDocument).dispatchEvent(e());
  }
  pointer("pointerdown");
  const yaw = n.rig.yaw;
  check(1);
  expect(n.rig.yaw).toBe(yaw);
  pointer("pointerup");
  check(1);
  n.cursor.set(2, 1, -3);
  ref.cursor.set(2, 1, -3);
  n.maxTargetRadius = ref.maxTargetRadius = 1.5;
  check(0);
  n.minTargetRadius = ref.minTargetRadius = 2.5;
  n.maxTargetRadius = ref.maxTargetRadius = 4;
  check(0.02);
  n.autoRotate = ref.autoRotate = false;
  check(1);
});

it.each([false, true])(
  "matches damped pan, rotation and coasting with idle motion (map=%s)",
  (map) => {
    const c = new PerspectiveCamera({ fieldOfView: Math.PI / 3, aspect: 2 }),
      r = new Three.PerspectiveCamera(60, 2);
    c.position.set(1, 4, 7);
    r.position.set(1, 4, 7);
    const s = surface(),
      rs = surface(),
      n = new (map ? MapControls : OrbitControls)(c, undefined, s),
      ref = new (map ? ThreeMap : ThreeOrbit)(r, rs);
    n.enableDamping = ref.enableDamping = true;
    n.dampingFactor = ref.dampingFactor = 0.2;
    const compare = () => {
      for (const k of ["x", "y", "z"]) {
        expect(c.position[k]).toBeCloseTo(r.position[k], 8);
        expect(n.target[k]).toBeCloseTo(ref.target[k], 8);
      }
    };
    const update = (dt) => {
      n.update(dt);
      ref.update(dt);
      r.updateMatrixWorld();
      compare();
    };
    const pointer = (type, x, y, button) => {
      r.updateMatrixWorld();
      const e = () =>
        Object.assign(new Event(type), {
          clientX: x,
          clientY: y,
          pageX: x,
          pageY: y,
          pointerId: 1,
          pointerType: "mouse",
          button,
        });
      s.dispatchEvent(e());
      (type === "pointerdown" ? rs : rs.ownerDocument).dispatchEvent(e());
      compare();
    };
    for (const button of [0, 2]) {
      pointer("pointerdown", 201, 101, button);
      pointer("pointermove", 204, 103, button);
      update(0.02);
      pointer("pointermove", 211, 106, button);
      pointer("pointerup", 211, 106, button);
      for (const dt of [0, 0.001, 0.033, 0.25]) update(dt);
    }
    n.autoRotate = ref.autoRotate = true;
    update(0.2);
    update(0.1);
    n.enableDamping = ref.enableDamping = false;
    update(0.01);
    update(0.02);
  },
);

it.each(
  [false, true].flatMap((map) =>
    [false, true].flatMap((ortho) =>
      [false, true].map((horizon) => ({ map, ortho, horizon })),
    ),
  ),
)(
  "matches r187 cursor-centered wheel, drag and pinch (map=$map, orthographic=$ortho, horizon=$horizon)",
  ({ map, ortho, horizon }) => {
    const c = ortho
      ? new OrthographicCamera({
          left: -3,
          right: 3,
          bottom: -1.5,
          top: 1.5,
          near: 0.1,
          far: 200,
        })
      : new PerspectiveCamera({ fieldOfView: Math.PI / 3, aspect: 2 });
    const r = ortho
      ? new Three.OrthographicCamera(-3, 3, 1.5, -1.5, 0.1, 200)
      : new Three.PerspectiveCamera(60, 2);
    c.position.set(1, horizon ? 0.8 : 6, 8);
    r.position.copy(c.position);
    const s = surface(),
      rs = surface();
    s.getBoundingClientRect = rs.getBoundingClientRect = () => ({
      left: 27,
      top: 13,
      width: 400,
      height: 200,
    });
    const n = new (map ? MapControls : OrbitControls)(c, undefined, s);
    const ref = new (map ? ThreeMap : ThreeOrbit)(r, rs);
    n.zoomToCursor = ref.zoomToCursor = true;
    n.minZoom = ref.minZoom = 0.86;
    n.maxZoom = ref.maxZoom = 1.18;
    const compare = (step) => {
      for (const k of ["x", "y", "z"]) {
        expect(c.position[k], step + "/position/" + k).toBeCloseTo(
          r.position[k],
          7,
        );
        expect(n.target[k], step + "/target/" + k).toBeCloseTo(
          ref.target[k],
          7,
        );
      }
      expect(c.zoom, step + "/zoom").toBeCloseTo(r.zoom, 10);
    };
    const send = (type, x, y, id = 1, deltaY = 0, touch = false) => {
      r.updateMatrixWorld();
      const event = () =>
        Object.assign(new Event(type), {
          clientX: x,
          clientY: y,
          pageX: x,
          pageY: y,
          button: 1,
          pointerId: id,
          pointerType: touch ? "touch" : "mouse",
          deltaY,
          deltaMode: 0,
          ctrlKey: false,
        });
      s.dispatchEvent(event());
      (type === "wheel" || type === "pointerdown"
        ? rs
        : rs.ownerDocument
      ).dispatchEvent(event());
      compare(type + "/" + x + "/" + deltaY);
    };
    try {
      for (const [x, y, delta] of [
        [321, 98, -150],
        [100, 156, -450],
        [391, 41, 950],
        [227, 113, -100],
      ])
        send("wheel", x, y, 1, delta);
      send("pointerdown", 122, 144);
      send("pointermove", 156, 120);
      send("pointermove", 228, 157);
      send("pointerup", 228, 157);
      send("pointerdown", 120, 92, 1, 0, true);
      send("pointerdown", 245, 142, 2, 0, true);
      send("pointermove", 275, 148, 2, 0, true);
      send("pointermove", 150, 86, 1, 0, true);
      send("pointerup", 275, 148, 2, 0, true);
      send("pointerup", 150, 86, 1, 0, true);
      ref.update();
      n.update();
      compare("idle");
    } finally {
      n.dispose();
      ref.dispose();
    }
  },
);
