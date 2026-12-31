import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { liveGeometryCount } from "@fourjs/geometry";
import { liveMaterialCount } from "@fourjs/materials";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import { threeAliases } from "../src/compat/aliases.js";
import { TrackballControls } from "../src/compat/addons/controls/TrackballControls.js";
import { ArcballControls } from "../src/compat/addons/controls/ArcballControls.js";
import { DragControls } from "../src/compat/addons/controls/DragControls.js";

const reference = recorded(
  new URL("./trackball-input-reference.test.mjs", import.meta.url),
);
const owned = [];
function own(resource) {
  owned.push(resource);
  return resource;
}
const counts = () => [liveGeometryCount(), liveMaterialCount()];
let initial;
beforeEach(() => {
  initial = counts();
});
afterEach(() => {
  for (const resource of owned.splice(0).reverse()) resource.dispose();
  vi.unstubAllGlobals();
  expect(counts()).toEqual(initial);
});
function send(target, type, data = {}) {
  const e = Object.assign(new Event(type, { cancelable: true }), data);
  target.dispatchEvent(e);
  return e.defaultPrevented;
}
function viewport() {
  const captures = new Set();
  const ownerDocument = Object.assign(new EventTarget(), {
    defaultView: new EventTarget(),
  });
  const surface = Object.assign(new EventTarget(), {
    ownerDocument,
    style: { touchAction: "pan-x", cursor: "crosshair" },
    width: 320,
    height: 180,
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.width, height: this.height };
    },
    setPointerCapture: (id) => captures.add(id),
    releasePointerCapture: (id) => captures.delete(id),
    hasPointerCapture: (id) => captures.has(id),
  });
  function pointer(type, x = 160, y = 90, extra = {}) {
    return send(surface, "pointer" + type, {
      clientX: x,
      clientY: y,
      button: 0,
      pointerType: "mouse",
      pointerId: 1,
      ...extra,
    });
  }
  const wheel = (deltaY, extra = {}) =>
    send(surface, "wheel", { deltaMode: 0, deltaY, ...extra });
  return {
    surface,
    pointer,
    captures,
    keyboard: ownerDocument.defaultView,
    wheel,
  };
}
function lens(ortho = false) {
  const c = ortho
    ? new F.OrthographicCamera(-4, 4, 2, -2)
    : new F.PerspectiveCamera(60, 16 / 9);
  c.position.z = 5;
  return c;
}
function box() {
  return new F.Mesh(own(new F.BoxGeometry()), own(new F.MeshBasicMaterial()));
}
function log(control, events = ["start", "change", "end"]) {
  const result = [];
  for (const name of events)
    control.addEventListener(name, (e) => {
      expect(e.target).toBe(control);
      result.push(e.object ? [name, e.object.name] : name);
    });
  return result;
}
it("resolves the exact add-on names through the package aliases", async () => {
  const aliases = threeAliases("fourJS");
  for (const name of ["ArcballControls", "TrackballControls", "DragControls"]) {
    const mod = await import(aliases["three/addons/controls/" + name + ".js"]);
    expect(Object.keys(mod)).toEqual([name]);
  }
});
it.each([true, false])(
  "matches recorded trackball camera frames (orthographic=%s)",
  (ortho) => {
    const record = reference.inOrder(
      "trackball mouse, keyboard, wheel, touch " + String(ortho),
    );
    const { surface, pointer, wheel, keyboard } = viewport();
    const c = lens(ortho);
    c.position.set(2, 3, 8);
    const control = own(new TrackballControls(c, surface));
    function frame() {
      control.update();
      for (const k of ["x", "y", "z"]) {
        expect(c.position[k]).toBeCloseTo(record("position"), 8);
        expect(c.up[k]).toBeCloseTo(record("up"), 8);
        expect(control.target[k]).toBeCloseTo(record("target"), 8);
      }
      expect(c.zoom).toBeCloseTo(record("zoom"), 8);
      const q = new F.Quaternion(
        ...["x", "y", "z", "w"].map((k) => record("quaternion." + k)),
      );
      expect(Math.abs(c.quaternion.dot(q))).toBeCloseTo(1, 8);
    }
    for (const fixed of [true, false]) {
      control.staticMoving = fixed;
      for (const [button, code] of [
        [0],
        [1],
        [2],
        [0, "KeyD"],
        [0, "KeyS"],
        [2, "KeyA"],
      ]) {
        if (code) send(keyboard, "keydown", { code });
        pointer("down", 80, 70, { button });
        pointer("move", 97, 79, { button });
        frame();
        pointer("move", 104, 89, { button });
        frame();
        pointer("up", 104, 89, { button });
        frame();
        frame();
        if (code) send(keyboard, "keyup", { code });
      }
      for (const deltaMode of [0, 1, 2]) {
        wheel(-3, { deltaMode });
        frame();
        frame();
      }
    }
  },
);
it("remaps trackball actions, respects locks and cancels input across resize, lost capture and reset", () => {
  const { surface, pointer, keyboard, wheel, captures } = viewport(),
    c = lens();
  const control = own(new TrackballControls(c));
  expect(control).toBeInstanceOf(F.Controls);
  control.handleResize();
  control.connect(surface);
  const events = log(control);
  surface.width = 240;
  control.handleResize();
  expect(control.screen.width).toBe(240);
  control.mouseButtons.LEFT = null;
  pointer("down");
  expect(captures.size).toBe(0);
  control.mouseButtons.LEFT = F.MOUSE.PAN;
  control.noPan = true;
  pointer("down");
  expect(captures.size).toBe(0);
  control.noPan = false;
  control.noZoom = true;
  expect(wheel(-125)).toBe(false);
  control.noRotate = true;
  control.keys = ["KeyE", "KeyZ", "KeyW"];
  send(keyboard, "keydown", { code: "KeyE" });
  pointer("down");
  expect(captures.size).toBe(0);
  send(keyboard, "keyup", { code: "KeyE" });
  pointer("down");
  pointer("move", 188);
  control.update();
  expect(control.target.x).toBeLessThan(0);
  send(surface, "lostpointercapture", { pointerId: 1 });
  expect(events).toEqual(["start", "change", "end"]);
  pointer("down");
  control.reset();
  expect(captures.size).toBe(0);
  expect(c.position.toArray()).toEqual([0, 0, 5]);
  expect(control.target.length()).toBe(0);
  control.enabled = false;
  pointer("down");
  control.update();
  expect(captures.size).toBe(0);
  control.enabled = true;
  control.dynamicDampingFactor = 2;
  expect(() => control.update()).toThrow(/Damping/);
  control.disconnect();
  expect(surface.style.touchAction).toBe("pan-x");
});
it.each([false, true])(
  "supports arcball picking, saved views, presets and gizmo lifetimes (orthographic=%s)",
  async (ortho) => {
    const { surface, pointer, wheel } = viewport(),
      c = lens(ortho);
    const scene = new F.Scene();
    const shape = box();
    scene.add(shape);
    const ball = own(new ArcballControls(c, surface, scene));
    ball.enableAnimations = false;
    const events = log(ball);
    expect(ball.unprojectOnObj(160, 90).z).toBeCloseTo(0.5);
    expect(ball.unprojectOnObj(317, 2)).toBeNull();
    ball.getRaycaster().far = 1;
    expect(ball.unprojectOnObj(160, 90)).toBeNull();
    ball.getRaycaster().far = Infinity;
    const helper = scene.children[1];
    ball.setGizmosVisible(false);
    expect(helper.visible).toBe(false);
    ball.activateGizmos(true);
    expect(helper.native.children[0].children[0].material.color[3]).toBe(1);
    ball.activateGizmos(false);
    ball.setGizmosVisible(true);
    expect(ball.getCursorNDC(80, 135).toArray()).toEqual([-0.5, -0.5]);
    ball.setTbRadius(0.5);
    expect(ball.unprojectOnTbSurface(160, 90).z).toBeCloseTo(
      ball.calculateTbRadius(),
      6,
    );
    expect(ball.unprojectOnTbPlane(160, 90).length()).toBeCloseTo(0);
    ball.enableGrid = true;
    pointer("down", 160, 90, { button: 2 });
    expect(scene.children.length).toBe(3);
    pointer("move", 180, 90);
    expect(ball.target.x).toBeLessThan(0);
    pointer("up");
    expect(scene.children.length).toBe(2);
    ball.reset();
    expect(ball.target.length()).toBeCloseTo(0);
    pointer("down");
    pointer("up");
    pointer("down");
    pointer("up");
    expect(ball.target.z).toBeCloseTo(0.5);
    if (ortho) expect(c.zoom).toBeCloseTo(1.1);
    else expect(c.position.z).toBeCloseTo(0.5 + 5 / 1.1);
    ball.saveState();
    let text = "";
    const clipboard = {
      async writeText(state) {
        text = state;
      },
      async readText() {
        return text;
      },
    };
    await ball.copyState(clipboard);
    expect(wheel(-125)).toBe(true);
    ball.focus(new F.Vector3(4, 3, 2));
    expect(ball.target.toArray()).toEqual([4, 3, 2]);
    await ball.pasteState(clipboard);
    expect(ball.target.z).toBeCloseTo(0.5);
    ball.setCenter(1, 0, 0);
    expect(() => ball.setStateFromJSON("{}")).toThrow(/Invalid/);
    ball.setStateFromJSON(text);
    expect(ball.target.z).toBeCloseTo(0.5);
    expect(events).toContain("start");
    expect(events).toContain("end");
    expect(() => ball.setCenter(0, 0, NaN)).toThrow(/center/);
    expect(() => ball.setTbRadius(0)).toThrow(/radius/);
    expect(() => ball.setFov(180)).toThrow(/field/);
    ball.setFov(75);
    if (!ortho) expect(c.fov).toBeCloseTo(75);
    ball.dispose();
    expect(scene.children).toEqual([shape]);
  },
);
it("preserves live arcball bindings when changing cameras and clamps camera edits", () => {
  const { surface, pointer, wheel } = viewport();
  const c = lens();
  const ball = own(new ArcballControls(c));
  expect(ball.unprojectOnObj(0, 0)).toBeNull();
  ball.drawGrid();
  expect(ball.setMouseAction("ROTATE", "WHEEL")).toBe(false);
  expect(ball.setMouseAction("PAN", 0)).toBe(true);
  expect(ball.unsetMouseAction("WHEEL")).toBe(true);
  expect(ball.unsetMouseAction("WHEEL")).toBe(false);
  ball.connect(surface);
  ball.maxDistance = 3;
  ball.update();
  expect(c.position.z).toBeCloseTo(3);
  const ortho = lens(true);
  ball.minZoom = 1.5;
  ball.setCamera(ortho);
  ball.update();
  expect(ball.object).toBe(ortho);
  expect(ortho.zoom).toBe(1.5);
  expect(wheel(-125)).toBe(false);
  pointer("down");
  pointer("move", 190);
  pointer("up");
  expect(ortho.position.x).toBeLessThan(0);
  expect(c.position.z).toBeCloseTo(3);
  ball.setMouseAction("ZOOM", "WHEEL");
  ball.enableZoom = false;
  expect(wheel(-125)).toBe(false);
});

it("animates double-click focus and cancels queued frames when disposed", () => {
  const queue = new Map();
  let next = 0;
  vi.stubGlobal("requestAnimationFrame", (callback) => {
    queue.set(++next, callback);
    return next;
  });
  vi.stubGlobal("cancelAnimationFrame", (id) => queue.delete(id));
  function advance(time) {
    const tick = queue.get(next);
    queue.delete(next);
    tick(time);
  }
  const { surface, pointer } = viewport();
  const ball = own(
    new ArcballControls(lens(), surface, new F.Scene().add(box())),
  );
  const events = log(ball);
  pointer("down");
  pointer("up");
  pointer("down");
  pointer("up");
  expect(queue.size).toBe(1);
  advance(0);
  advance(250);
  expect(ball.target.z).toBeCloseTo(0.5 * 0.875);
  expect(events.at(-1)).toBe("change");
  ball.dispose();
  expect(queue.size).toBe(0);
});

it.each([TrackballControls, ArcballControls])(
  "handles simultaneous pointer ids and tears down on owner-window blur (%s)",
  (Driver) => {
    const { surface, pointer, keyboard, captures } = viewport();
    const c = lens();
    const control = own(new Driver(c, surface));
    const events = log(control);
    const first = { pointerId: 5, pointerType: "touch" },
      second = { pointerId: 7, pointerType: "touch" };
    pointer("down", 140, 90, first);
    pointer("down", 180, 90, second);
    control.update();
    pointer("move", 200, 90, second);
    control.update();
    expect(c.position.distanceTo(control.target)).toBeLessThan(5);
    expect(captures.size).toBe(2);
    pointer("up", 140, 90, first);
    expect(captures.size).toBe(1);
    send(keyboard, "blur");
    expect(captures.size).toBe(0);
    expect(events.filter((x) => x === "start")).toHaveLength(1);
    expect(events.filter((x) => x === "end")).toHaveLength(1);
  },
);

it.each([false, true])(
  "drags at grabbed depth through a rotated, scaled parent (orthographic=%s)",
  (ortho) => {
    const { surface, pointer, captures } = viewport();
    const c = lens(ortho);
    const parent = new F.Group();
    parent.rotation.z = Math.PI / 2;
    parent.scale.set(2, 1.5, 1);
    const child = box();
    child.name = "cube";
    parent.add(child);
    const drag = own(new DragControls([parent], c, surface));
    const sequence = log(drag, [
      "hoveron",
      "hoveroff",
      "dragstart",
      "drag",
      "dragend",
    ]);
    expect(send(surface, "contextmenu")).toBe(true);
    expect(drag.object).toBe(c);
    pointer("move", 160);
    expect(surface.style.cursor).toBe("pointer");
    pointer("down", 165);
    expect(surface.style.cursor).toBe("move");
    pointer("move", 195, 90, { pointerId: 4 });
    expect(child.position.length()).toBe(0);
    pointer("move", 195, 90);
    pointer("up", 195, 90);
    const dx = ortho ? 0.75 : (30 * 10 * Math.tan(Math.PI / 6)) / 180;
    expect(child.position.y).toBeCloseTo(-dx / 1.5, 6);
    expect(child.getWorldPosition(new F.Vector3()).x).toBeCloseTo(dx, 6);
    expect(parent.position.length()).toBe(0);
    expect(captures.size).toBe(0);
    pointer("leave");
    expect(surface.style.cursor).toBe("crosshair");
    expect(sequence).toEqual(
      ["hoveron", "dragstart", "drag", "dragend", "hoveroff"].map((type) => [
        type,
        "cube",
      ]),
    );
    drag.recursive = false;
    pointer("down", 195);
    expect(captures.size).toBe(0);
    drag.recursive = true;
    drag.transformGroup = true;
    parent.name = "container";
    pointer("down", 195);
    pointer("move", 205, 100);
    expect(parent.position.x).toBeGreaterThan(0);
    expect(parent.position.y).toBeLessThan(0);
    pointer("cancel");
    expect(sequence.at(-1)).toEqual(["dragend", "container"]);
    drag.disconnect();
    expect(surface.style.touchAction).toBe("pan-x");
  },
);

it("rotates in camera axes and lets touch, hover and pointer ownership change independently", () => {
  const { surface, pointer, captures, keyboard } = viewport();
  const c = lens(true);
  const group = new F.Group(),
    shape = box();
  group.rotation.z = Math.PI / 2;
  group.add(shape);
  const drag = own(new DragControls([group], c));
  drag.connect(surface);
  drag.raycaster.far = 1;
  pointer("down");
  expect(drag.state).toBe(-1);
  drag.raycaster.far = Infinity;
  pointer("down", 160, 90, { button: 1 });
  pointer("down", 160, 90, { isPrimary: false });
  expect(captures.size).toBe(0);
  pointer("down", 160, 90, { button: 2 });
  pointer("move", 180, 90);
  expect(shape.position.length()).toBe(0);
  expect(shape.quaternion.x).toBeCloseTo(Math.sin(0.125 / 2), 6);
  pointer("up");
  drag.touches.ONE = F.TOUCH.ROTATE;
  const touch = { pointerType: "touch" };
  pointer("down", 160, 90, touch);
  pointer("move", 160, 108, touch);
  expect(shape.quaternion.y).not.toBe(0);
  pointer("up", 160, 108, touch);
  drag.touches.ONE = F.TOUCH.PAN;
  pointer("down", 160, 90, touch);
  send(keyboard, "blur");
  expect(captures.size).toBe(0);
  drag.touches.ONE = null;
  pointer("down", 160, 90, touch);
  expect(captures.size).toBe(0);
  drag.enabled = false;
  pointer("down");
  pointer("move");
  expect(send(surface, "contextmenu")).toBe(false);
  drag.enabled = true;
  surface.width = 0;
  pointer("down");
  expect(captures.size).toBe(0);
  surface.width = 320;
  pointer("down");
  const next = viewport();
  drag.connect(next.surface);
  expect(captures.size).toBe(0);
  expect(surface.style.touchAction).toBe("pan-x");
  next.pointer("down");
  expect(next.captures.size).toBe(1);
  drag.dispose();
  expect(next.captures.size).toBe(0);
  expect(next.surface.style.cursor).toBe("crosshair");
});

it.each([false, true])(
  "keeps the point beneath the cursor fixed on wheel zoom (orthographic=%s)",
  (ortho) => {
    const { surface, wheel } = viewport();
    const ball = own(new ArcballControls(lens(ortho), surface));
    ball.cursorZoom = true;
    const before = ball.unprojectOnTbPlane(214, 101);
    wheel(-125, { clientX: 214, clientY: 101 });
    const after = ball.unprojectOnTbPlane(214, 101);
    expect(ball.target.x).toBeGreaterThan(0);
    expect(after.add(ball.target).distanceTo(before)).toBeLessThan(1e-5);
  },
);

it("keeps the arcball helper aligned to a parented camera and reinstalls it on a lens switch", () => {
  const scene = new F.Scene();
  const parent = new F.Group();
  parent.position.x = 3;
  const c = lens();
  parent.add(c);
  scene.add(parent);
  const ball = own(new ArcballControls(c, null, scene));
  ball.setCenter(3, 0, 0);
  const helper = scene.children[1];
  expect(helper.getWorldPosition(new F.Vector3()).x).toBeCloseTo(3);
  ball.setCamera(lens(true));
  expect(scene.children).toEqual([parent, helper]);
  ball.reset();
  expect(ball.getCursorNDC(15, 2).length()).toBe(0);
});

it("falls back to local keyboard ownership and ignores spurious pointer releases", () => {
  const { surface, pointer, captures } = viewport();
  delete surface.ownerDocument.defaultView;
  const c = own(new TrackballControls(lens(), surface));
  c.mouseButtons.LEFT = 99;
  pointer("down");
  pointer("move");
  pointer("up");
  expect(captures.size).toBe(0);
  c.disconnect();
  c.reset();
  delete surface.ownerDocument;
  c.connect(surface);
  send(surface, "keydown", { code: "KeyA" });
  pointer("down");
  expect(captures.size).toBe(1);
  captures.clear();
  pointer("up");
  send(surface, "lostpointercapture", { pointerId: 1 });
  pointer("down", 140, 90, { pointerType: "touch" });
  pointer("down", 180, 90, { pointerType: "touch", pointerId: 2 });
  pointer("cancel");
  expect(captures.size).toBe(0);
});

it("cleans up hover state during rotation of a root object", () => {
  const { surface, pointer, captures } = viewport();
  delete surface.style.cursor;
  const drag = own(new DragControls([box()], lens(), surface));
  pointer("move", 160, 90, { pointerType: "touch" });
  pointer("move");
  pointer("down", 160, 90, { button: 2 });
  pointer("leave");
  pointer("up", 0, 0, { pointerId: 42 });
  expect(captures.size).toBe(1);
  pointer("up");
  expect(surface.style.cursor).toBe("");
  drag.dispose();
});

it("removes typed drag listeners without affecting the picker", () => {
  const { surface, pointer } = viewport();
  const object = box();
  const drag = own(new DragControls([object], lens(), surface));
  const onDrag = vi.fn();
  drag.addEventListener("drag", onDrag);
  drag.removeEventListener("drag", onDrag);
  pointer("down");
  pointer("move", 170, 90);
  expect(onDrag).not.toHaveBeenCalled();
  expect(object.position.x).toBeGreaterThan(0);
});
