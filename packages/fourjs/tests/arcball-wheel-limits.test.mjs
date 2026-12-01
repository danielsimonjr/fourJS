import { expect, it, vi, afterEach } from "vitest";
import * as Three from "three";
import { ArcballControls as Reference } from "three/addons/controls/ArcballControls.js";
import { PerspectiveCamera, OrthographicCamera } from "@fourjs/scene";
import { ArcballControls } from "../src/arcball-controls.js";
afterEach(() => vi.unstubAllGlobals());
it.each([true, false])(
  "clamps wheel zoom at the same limits as r187 (orthographic=%s)",
  (ortho) => {
    vi.stubGlobal(
      "window",
      Object.assign(new EventTarget(), { devicePixelRatio: 1 }),
    );
    const surface = Object.assign(new EventTarget(), {
      style: {},
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 300,
        height: 200,
      }),
    });
    const c = ortho
      ? new OrthographicCamera()
      : new PerspectiveCamera({ fieldOfView: Math.PI / 3 });
    const r = ortho
      ? new Three.OrthographicCamera(-1, 1, 1, -1)
      : new Three.PerspectiveCamera(60, 1.5);
    c.position.z = r.position.z = 10;
    const n = new ArcballControls(c, () => [], undefined, surface),
      ref = new Reference(r, surface);
    n.minDistance = ref.minDistance = 9;
    n.maxDistance = ref.maxDistance = 10.5;
    n.minZoom = ref.minZoom = 0.9;
    n.maxZoom = ref.maxZoom = 1.15;
    n.minFov = (58 * Math.PI) / 180;
    ref.minFov = 58;
    n.maxFov = (61 * Math.PI) / 180;
    ref.maxFov = 61;
    for (const [deltaY, deltaX, shiftKey] of [
      [-1000, 0, false],
      [2000, 0, false],
      [-125, 0, false],
      [125, 1000, true],
      [-125, -1000, true],
    ]) {
      surface.dispatchEvent(
        Object.assign(new Event("wheel", { cancelable: true }), {
          deltaY,
          deltaX,
          shiftKey,
          clientX: 150,
          clientY: 100,
        }),
      );
      expect(c.zoom).toBeCloseTo(r.zoom, 9);
      expect(c.position.z).toBeCloseTo(r.position.z, 9);
      if (!ortho) expect(c.fieldOfView).toBeCloseTo((r.fov * Math.PI) / 180, 9);
    }
    n.dispose();
    ref.dispose();
  },
);

it.each([true, false])(
  "pans the orbit pivot and camera with right/modified drag like r187 (orthographic=%s)",
  (ortho) => {
    const win = new EventTarget();
    vi.stubGlobal("window", Object.assign(win, { devicePixelRatio: 1 }));
    const surface = Object.assign(new EventTarget(), {
      style: {},
      getBoundingClientRect: () => ({
        left: 22,
        top: 15,
        bottom: 215,
        width: 300,
        height: 200,
      }),
    });
    const c = ortho
      ? new OrthographicCamera({
          left: -3,
          right: 3,
          top: 2,
          bottom: -2,
          zoom: 1.3,
        })
      : new PerspectiveCamera({
          fieldOfView: Math.PI / 3,
          aspect: 1.5,
          zoom: 1.3,
        });
    const r = ortho
      ? new Three.OrthographicCamera(-3, 3, 2, -2)
      : new Three.PerspectiveCamera(60, 1.5);
    r.zoom = 1.3;
    r.updateProjectionMatrix();
    c.position.set(2, 4, 8);
    r.position.set(2, 4, 8);
    const n = new ArcballControls(c, () => [], undefined, surface),
      ref = new Reference(r, surface);
    n.enableAnimations = ref.enableAnimations = false;
    function send(type, x, y, button, ctrlKey) {
      const event = () =>
        Object.assign(new Event(type), {
          clientX: x,
          clientY: y,
          button,
          ctrlKey,
          pointerType: "mouse",
          pointerId: 3,
        });
      surface.dispatchEvent(event());
      if (type !== "pointerdown") win.dispatchEvent(event());
      for (const k of ["x", "y", "z"]) {
        expect(c.position[k]).toBeCloseTo(r.position[k], 8);
        expect(n.rig.target[k]).toBeCloseTo(ref._gizmos.position[k], 8);
      }
    }
    for (const [button, ctrl] of [
      [2, false],
      [0, true],
    ]) {
      send("pointerdown", 142, 112, button, ctrl);
      send("pointermove", 177, 93, button, ctrl);
      send("pointermove", 129, 141, button, ctrl);
      send("pointerup", 129, 141, button, ctrl);
    }
    n.enablePan = ref.enablePan = false;
    send("pointerdown", 142, 112, 2, false);
    send("pointermove", 159, 118, 2, false);
    send("pointerup", 159, 118, 2, false);
    n.dispose();
    ref.dispose();
  },
);

it.each([false, true])(
  "compares remapped arcball buttons, wheel, modifier changes and lens limits to r187 (ortho=%s)",
  (ortho) => {
    const win = new EventTarget();
    vi.stubGlobal("window", Object.assign(win, { devicePixelRatio: 1 }));
    const surface = Object.assign(new EventTarget(), {
      style: {},
      getBoundingClientRect: () => ({
        left: 20,
        top: 12,
        bottom: 212,
        width: 300,
        height: 200,
      }),
    });
    const camera = ortho
      ? new OrthographicCamera({ left: -3, right: 3, top: 2, bottom: -2 })
      : new PerspectiveCamera({ fieldOfView: Math.PI / 3, aspect: 1.5 });
    const r = ortho
      ? new Three.OrthographicCamera(-3, 3, 2, -2)
      : new Three.PerspectiveCamera(60, 1.5);
    camera.position.set(0, 0, 8);
    r.position.copy(camera.position);
    const n = new ArcballControls(camera, () => [], undefined, surface),
      ref = new Reference(r, surface);
    n.enableAnimations = ref.enableAnimations = false;
    n.minZoom = ref.minZoom = 0.75;
    n.maxZoom = ref.maxZoom = 1.1;
    n.minDistance = ref.minDistance = 6;
    n.maxDistance = ref.maxDistance = 9;
    n.minFov = (45 * Math.PI) / 180;
    n.maxFov = (72 * Math.PI) / 180;
    ref.minFov = 45;
    ref.maxFov = 72;
    const check = (stage) => {
      for (const k of ["x", "y", "z"]) {
        expect(camera.position[k], stage + "/position/" + k).toBeCloseTo(
          r.position[k],
          8,
        );
        expect(n.rig.target[k], stage + "/target/" + k).toBeCloseTo(
          ref._gizmos.position[k],
          8,
        );
      }
      expect(camera.zoom, stage + "/zoom").toBeCloseTo(r.zoom, 9);
      if (!ortho)
        expect(camera.fieldOfView, stage + "/fov").toBeCloseTo(
          (r.fov * Math.PI) / 180,
          9,
        );
    };
    const send = (type, x, y, button, shiftKey = false, ctrlKey = false) => {
      const e = () =>
        Object.assign(new Event(type, { cancelable: true }), {
          clientX: x,
          clientY: y,
          button,
          pointerId: 1,
          pointerType: "mouse",
          shiftKey,
          ctrlKey,
          deltaX: 0,
          deltaY: 125,
        });
      surface.dispatchEvent(e());
      if (type !== "pointerdown" && type !== "wheel") win.dispatchEvent(e());
      check([type, x, y, button, shiftKey, ctrlKey].join("/"));
    };
    try {
      for (const [operation, mouse, key] of [
        ["ZOOM", 0, null],
        ["FOV", 0, "SHIFT"],
        ["PAN", 1, null],
        ["ROTATE", 2, null],
        ["ZOOM", "WHEEL", "CTRL"],
        ["FOV", "WHEEL", null],
        ["PAN", "WHEEL", null],
        ["bogus", 2, null],
        ["PAN", 7, null],
        ["PAN", 2, "ALT"],
      ]) {
        expect(n.setMouseAction(operation, mouse, key)).toBe(
          ref.setMouseAction(operation, mouse, key),
        );
      }
      send("pointerdown", 165, 105, 0);
      send("pointermove", 171, 45, 0);
      send("pointermove", 180, 184, 0);
      send("pointermove", 164, 90, 0, true);
      send("pointermove", 181, 51, 0, true);
      send("pointerup", 181, 51, 0, true);
      send("wheel", 160, 100, 0, false, true);
      send("wheel", 160, 100, 0);
      send("pointerdown", 145, 102, 1, false, true);
      send("pointermove", 178, 115, 1, false, true);
      send("pointerup", 178, 115, 1, false, true);
      send("pointerdown", 152, 108, 2);
      send("pointermove", 172, 110, 2);
      send("pointerup", 172, 110, 2);
      for (const key of ["CTRL", null, null])
        expect(n.unsetMouseAction("WHEEL", key)).toBe(
          ref.unsetMouseAction("WHEEL", key),
        );
      send("wheel", 151, 109, 0);
    } finally {
      n.dispose();
      ref.dispose();
    }
  },
);

it.each([false, true])(
  "round-trips saved and clipboard views with the r187 camera and pivot (ortho=%s)",
  async (ortho) => {
    vi.stubGlobal(
      "window",
      Object.assign(new EventTarget(), { devicePixelRatio: 1 }),
    );
    const surface = Object.assign(new EventTarget(), {
      style: {},
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        bottom: 200,
        width: 300,
        height: 200,
      }),
    });
    const c = ortho
      ? new OrthographicCamera({
          left: -3,
          right: 3,
          top: 2,
          bottom: -2,
          near: 0.1,
          far: 200,
        })
      : new PerspectiveCamera({
          aspect: 1.5,
          fieldOfView: Math.PI / 3,
          near: 0.1,
          far: 200,
        });
    const r = ortho
      ? new Three.OrthographicCamera(-3, 3, 2, -2, 0.1, 200)
      : new Three.PerspectiveCamera(60, 1.5, 0.1, 200);
    c.position.set(2, 4, 8);
    r.position.copy(c.position);
    const n = new ArcballControls(c, () => [], undefined, surface),
      ref = new Reference(r, surface);
    n.enableAnimations = ref.enableAnimations = false;
    const clipboard = () => {
      let text = "";
      return {
        async readText() {
          return text;
        },
        async writeText(value) {
          text = value;
        },
      };
    };
    const nativeClipboard = clipboard(),
      refClipboard = clipboard();
    vi.stubGlobal("navigator", { clipboard: refClipboard });
    const compare = () => {
      for (const k of ["x", "y", "z"]) {
        expect(c.position[k]).toBeCloseTo(r.position[k], 8);
        expect(n.rig.target[k]).toBeCloseTo(ref._gizmos.position[k], 8);
      }
      expect(Math.abs(c.rotation.dot(r.quaternion))).toBeCloseTo(1, 8);
      expect(c.near).toBe(r.near);
      expect(c.far).toBe(r.far);
      expect(c.zoom).toBeCloseTo(r.zoom, 9);
      if (!ortho) expect(c.fieldOfView).toBeCloseTo((r.fov * Math.PI) / 180, 9);
    };
    const wheel = (deltaY, shiftKey) =>
      surface.dispatchEvent(
        Object.assign(new Event("wheel", { cancelable: true }), {
          deltaY,
          deltaX: 0,
          shiftKey,
          clientX: 150,
          clientY: 100,
        }),
      );
    try {
      wheel(-250, false);
      wheel(125, true);
      compare();
      n.saveState();
      ref.saveState();
      await n.copyState(nativeClipboard);
      ref.copyState();
      const original = n.getStateJSON();
      wheel(500, false);
      n.reset();
      ref.reset();
      compare();
      wheel(350, false);
      wheel(-125, true);
      c.near = r.near = 0.2;
      c.far = r.far = 40;
      c.updateProjectionMatrix();
      r.updateProjectionMatrix();
      await n.pasteState(nativeClipboard);
      ref.pasteState();
      await Promise.resolve();
      compare();
      vi.stubGlobal("navigator", { clipboard: nativeClipboard });
      await n.copyState();
      wheel(125, false);
      await n.pasteState();
      ref.reset();
      compare();
      for (const invalid of [
        "null",
        JSON.stringify({ ...JSON.parse(original), target: [1, null, 2] }),
        JSON.stringify({ ...JSON.parse(original), rotation: [0, 0, 0, 0] }),
        JSON.stringify({ ...JSON.parse(original), distance: -1 }),
        JSON.stringify({ ...JSON.parse(original), zoom: -1 }),
        JSON.stringify({ ...JSON.parse(original), near: false }),
        JSON.stringify({ ...JSON.parse(original), far: -100 }),
        JSON.stringify({ ...JSON.parse(original), type: "bad" }),
        ...(!ortho
          ? [JSON.stringify({ ...JSON.parse(original), fieldOfView: 8 })]
          : []),
      ]) {
        const before = n.getStateJSON();
        expect(() => n.setStateFromJSON(invalid)).toThrow("Arcball view");
        expect(n.getStateJSON()).toEqual(before);
      }
      vi.stubGlobal("navigator", {});
      await expect(n.copyState()).rejects.toThrow("unavailable");
    } finally {
      n.dispose();
      ref.dispose();
    }
  },
);

it.each(
  [false, true].flatMap((ortho) =>
    ["all", "pan", "rotate", "zoom", "pan-zoom", "rotate-zoom"].map((mode) => ({
      ortho,
      mode,
    })),
  ),
)(
  "matches r187 simultaneous Arcball touch pan, rotation and pinch (ortho=$ortho, mode=$mode)",
  ({ ortho, mode }) => {
    const win = new EventTarget();
    vi.stubGlobal("window", Object.assign(win, { devicePixelRatio: 1 }));
    const surface = Object.assign(new EventTarget(), {
      style: {},
      getBoundingClientRect: () => ({
        left: 20,
        top: 10,
        bottom: 210,
        width: 300,
        height: 200,
      }),
    });
    const c = ortho
      ? new OrthographicCamera({
          left: -3,
          right: 3,
          top: 2,
          bottom: -2,
          zoom: 1.16,
        })
      : new PerspectiveCamera({
          aspect: 1.5,
          fieldOfView: Math.PI / 3,
          zoom: 1.16,
        });
    const r = ortho
      ? new Three.OrthographicCamera(-3, 3, 2, -2)
      : new Three.PerspectiveCamera(60, 1.5);
    c.position.set(2, 4, 8);
    r.position.copy(c.position);
    r.zoom = 1.16;
    r.updateProjectionMatrix();
    const n = new ArcballControls(c, () => [], undefined, surface),
      ref = new Reference(r, surface);
    n.enableAnimations = ref.enableAnimations = false;
    n.enablePan = ref.enablePan = mode === "all" || mode.includes("pan");
    n.enableRotate = ref.enableRotate =
      mode === "all" || mode.includes("rotate");
    n.enableZoom = ref.enableZoom = mode === "all" || mode.includes("zoom");
    if (mode === "zoom") {
      n.minZoom = ref.minZoom = 1.09;
      n.maxZoom = ref.maxZoom = 1.21;
      n.minDistance = ref.minDistance = 8.8;
      n.maxDistance = ref.maxDistance = 9.5;
    }
    const send = (type, x, y, id = 1) => {
      const e = () =>
        Object.assign(new Event(type), {
          button: 0,
          clientX: x,
          clientY: y,
          pointerId: id,
          pointerType: "touch",
          isPrimary: id === 1,
        });
      surface.dispatchEvent(e());
      if (type !== "pointerdown") win.dispatchEvent(e());
      const label = [type, x, y, id].join("/");
      for (const k of ["x", "y", "z"]) {
        expect(c.position[k], label + "/position/" + k).toBeCloseTo(
          r.position[k],
          8,
        );
        expect(n.rig.target[k], label + "/target/" + k).toBeCloseTo(
          ref._gizmos.position[k],
          8,
        );
      }
      expect(
        Math.abs(c.rotation.dot(r.quaternion)),
        label + "/rotation",
      ).toBeCloseTo(1, 8);
      expect(c.zoom, label + "/zoom").toBeCloseTo(r.zoom, 8);
      if (!ortho)
        expect(c.fieldOfView, label + "/fov").toBeCloseTo(
          (r.fov * Math.PI) / 180,
          8,
        );
    };
    try {
      send("pointerdown", 110, 86);
      send("pointerdown", 235, 127, 2);
      send("pointermove", 255, 142, 2);
      send("pointermove", 120, 75);
      send("pointermove", 200, 137, 2);
      if (!ortho && mode === "all") {
        send("pointerdown", 161, 151, 3);
        send("pointermove", 180, 137, 3);
        send("pointermove", 146, 101);
        send("pointerup", 180, 137, 3);
        send("pointerup", 200, 137, 2);
        send("pointerup", 146, 101);
      } else {
        send("pointerup", 200, 137, 2);
        send("pointermove", 124, 74);
        send("pointermove", 161, 77);
        send("pointermove", 174, 87);
        send("pointerup", 174, 87);
      }
    } finally {
      n.dispose();
      ref.dispose();
    }
  },
);
