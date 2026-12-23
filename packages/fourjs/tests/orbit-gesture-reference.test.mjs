import { expect, it } from "vitest";
import { PerspectiveCamera, OrthographicCamera } from "@fourjs/scene";
import { OrbitControls, MapControls } from "../src/map-controls.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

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
    const r187 = recording.inOrder(`drag and touch orbit=${orbit}`);
    const c = new PerspectiveCamera({ fieldOfView: Math.PI / 3, aspect: 2 });
    c.position.set(2, 5, 8);
    const s = surface();
    const controls = new (orbit ? OrbitControls : MapControls)(c, undefined, s);
    function send(
      type,
      x,
      y,
      button = 0,
      id = 1,
      touch = false,
      shiftKey = false,
    ) {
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
      const { position, target } = r187("view");
      for (const [i, k] of ["x", "y", "z"].entries()) {
        expect(c.position[k]).toBeCloseTo(position[i], 7);
        expect(controls.target[k]).toBeCloseTo(target[i], 7);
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
    controls.touches = { one: "pan", two: "zoom-pan" };
    for (const b of [0, 1, 2]) drag(b);
    touch();
  },
);

it("matches idle orbit speed and target limits through input and variable frame intervals", () => {
  const r187 = recording.inOrder("idle orbit and target limits");
  const c = new PerspectiveCamera({ fieldOfView: Math.PI / 3, aspect: 2 });
  c.position.set(2, 5, 8);
  const s = surface(),
    n = new OrbitControls(c, undefined, s);
  n.autoRotate = true;
  n.autoRotateSpeed = -1.5;
  function check(dt) {
    n.update(dt);
    const { position, target } = r187("view");
    for (const [i, k] of ["x", "y", "z"].entries()) {
      expect(c.position[k]).toBeCloseTo(position[i], 9);
      expect(n.target[k]).toBeCloseTo(target[i], 9);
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
  }
  pointer("pointerdown");
  const yaw = n.rig.yaw;
  check(1);
  expect(n.rig.yaw).toBe(yaw);
  pointer("pointerup");
  check(1);
  n.cursor.set(2, 1, -3);
  n.maxTargetRadius = 1.5;
  check(0);
  n.minTargetRadius = 2.5;
  n.maxTargetRadius = 4;
  check(0.02);
  n.autoRotate = false;
  check(1);
});

it.each([false, true])(
  "matches damped pan, rotation and coasting with idle motion (map=%s)",
  (map) => {
    const r187 = recording.inOrder(`damping map=${map}`);
    const c = new PerspectiveCamera({ fieldOfView: Math.PI / 3, aspect: 2 });
    c.position.set(1, 4, 7);
    const s = surface(),
      n = new (map ? MapControls : OrbitControls)(c, undefined, s);
    n.enableDamping = true;
    n.dampingFactor = 0.2;
    const compare = () => {
      const { position, target } = r187("view");
      for (const [i, k] of ["x", "y", "z"].entries()) {
        expect(c.position[k]).toBeCloseTo(position[i], 8);
        expect(n.target[k]).toBeCloseTo(target[i], 8);
      }
    };
    const update = (dt) => {
      n.update(dt);
      compare();
    };
    const pointer = (type, x, y, button) => {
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
    n.autoRotate = true;
    update(0.2);
    update(0.1);
    n.enableDamping = false;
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
    const r187 = recording.inOrder(
      `cursor map=${map} orthographic=${ortho} horizon=${horizon}`,
    );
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
    c.position.set(1, horizon ? 0.8 : 6, 8);
    const s = surface();
    s.getBoundingClientRect = () => ({
      left: 27,
      top: 13,
      width: 400,
      height: 200,
    });
    const n = new (map ? MapControls : OrbitControls)(c, undefined, s);
    n.zoomToCursor = true;
    n.minZoom = 0.86;
    n.maxZoom = 1.18;
    const compare = (step) => {
      const { position, target, zoom } = r187("view");
      for (const [i, k] of ["x", "y", "z"].entries()) {
        expect(c.position[k], step + "/position/" + k).toBeCloseTo(
          position[i],
          7,
        );
        expect(n.target[k], step + "/target/" + k).toBeCloseTo(target[i], 7);
      }
      expect(c.zoom, step + "/zoom").toBeCloseTo(zoom, 10);
    };
    const send = (type, x, y, id = 1, deltaY = 0, touch = false) => {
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
      n.update();
      compare("idle");
    } finally {
      n.dispose();
    }
  },
);
