import { describe, expect, it } from "vitest";
import * as Three from "three";
import { TransformControls as Reference } from "three/addons/controls/TransformControls.js";
import {
  PointerInput,
  TransformControls,
  pick,
  type SurfacePointerListener,
} from "@fourjs/input";
import { Vector3 } from "@fourjs/math";
import {
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  resolveWorldTransform,
} from "@fourjs/scene";
import { TransformGizmo } from "../src/transform-gizmo.js";
function fixture(perspective = false) {
  const camera = perspective
    ? new PerspectiveCamera({
        fieldOfView: Math.PI / 2,
        aspect: 1,
        near: 0.1,
        far: 30,
      })
    : new OrthographicCamera({
        left: -1,
        right: 1,
        top: 1,
        bottom: -1,
        near: 0.1,
        far: 30,
      });
  camera.position.z = 4;
  const listeners = new Map<string, SurfacePointerListener>();
  const surface = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
    addEventListener: (k: string, f: SurfacePointerListener) =>
      listeners.set(k, f),
    removeEventListener: (k: string) => listeners.delete(k),
  };
  const node = new Group(),
    parent = new Group();
  const controls = new TransformControls(camera).attach(node);
  const input = new PointerInput(surface, {
    camera,
    pickables: () => gizmo.pickables,
  });
  const gizmo: TransformGizmo = new TransformGizmo(controls, input, 0.75);
  parent.position.set(1, -2, 0.5);
  parent.scale.set(1.5, 0.6, 1);
  parent.add(gizmo);
  gizmo.update();
  const fire = (k: string, x: number, y: number) =>
    listeners.get(k)!({
      clientX: 100 * (x + 1),
      clientY: 100 * (1 - y),
      pointerId: 17,
    });
  const hit = (x: number, y: number) =>
    pick(camera, x, y, gizmo.pickables)[0]?.node.name;
  return { node, camera, controls, input, gizmo, parent, fire, hit };
}
describe("pickable transform gizmo", () => {
  it("picks visible handle triangles, captures a drag, and reorients local handles", () => {
    const { node, controls, gizmo, input, hit, fire } = fixture();
    expect(hit(0.58, 0)).toBe("X");
    expect(hit(0.21, 0.21)).toBe("XY");
    expect(gizmo.pickables.map((p) => p.node.name)).not.toContain("Z");
    fire("pointerdown", 0.58, 0);
    fire("pointermove", 0.88, 0.5);
    fire("pointerup", 0.88, 0.5);
    expect(node.position.x).toBeCloseTo(0.3);
    expect(node.position.y).toBe(0);
    node.rotation.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    controls.options.space = "local";
    gizmo.update();
    expect(hit(0.3, 0.58)).toBe("X");
    controls.options.mode = "rotate";
    gizmo.update();
    expect(
      hit(0.3 + (0.75 * 1.08) / Math.sqrt(2), (0.75 * 1.08) / Math.sqrt(2)),
    ).toBe("E");
    expect(hit(0.3, 0)).toBe("XYZE");
    controls.options.mode = "scale";
    gizmo.update();
    expect(hit(0.3, 0.68)).toBe("X");
    const handles = [...gizmo.pickables];
    gizmo.dispose();
    gizmo.dispose();
    expect(gizmo.parent).toBeNull();
    expect(gizmo.pickables).toHaveLength(0);
    expect(handles.every((h) => !h.node.parent)).toBe(true);
    input.dispose();
  });
  it("preserves apparent size in perspective and hides invalid camera/parent frames", () => {
    const { node, camera, controls, input, gizmo, parent, hit } = fixture(true);
    expect(hit(0.58, 0)).toBe("X");
    camera.position.set(0, 0, 8);
    gizmo.update();
    expect(hit(0.58, 0)).toBe("X");
    const world = resolveWorldTransform(gizmo);
    expect(world.elements[0]).toBeCloseTo(6);
    node.position.set(0, 0, 10);
    gizmo.update();
    expect(gizmo.visible).toBe(false);
    node.position.set(0, 0, 0);
    parent.scale.set(0, 1, 1);
    gizmo.update();
    expect(gizmo.visible).toBe(false);
    controls.detach();
    gizmo.update();
    expect(gizmo.pickables).toHaveLength(0);
    expect(() => new TransformGizmo(controls, input, 0)).toThrow(RangeError);
    gizmo.dispose();
    input.dispose();
  });
});

it("matches r187 handle visibility for individual axis, plane and rotation filters", () => {
  const { camera, controls, gizmo, input } = fixture();
  camera.position.set(3, 4, 5);
  camera.lookAt(new Vector3());
  const rc = new Three.OrthographicCamera(-1, 1, 1, -1, 0.1, 30),
    target = new Three.Group(),
    scene = new Three.Scene();
  rc.position.copy(camera.position);
  rc.lookAt(0, 0, 0);
  const ref = new Reference(rc);
  ref.attach(target);
  scene.add(rc, target, ref.getHelper());
  const parts = ["X", "Y", "Z", "XY", "YZ", "XZ", "E", "XYZE"] as const;
  try {
    for (const mode of ["translate", "scale", "rotate"] as const) {
      controls.options.mode = mode;
      ref.setMode(mode);
      for (const disable of [null, ...parts]) {
        controls.options.hiddenAxes = disable ? new Set([disable]) : new Set();
        for (const part of parts) ref[`show${part}`] = part !== disable;
        gizmo.update();
        scene.updateMatrixWorld(true);
        const picker = (
          ref as unknown as { _gizmo: { picker: Record<string, Three.Group> } }
        )._gizmo.picker[mode]!;
        const visible = [
          ...new Set(
            picker.children
              .filter((node) => node.visible)
              .map((node) => node.name),
          ),
        ].sort();
        expect(
          [...new Set(gizmo.pickables.map((p) => p.node.name))].sort(),
          mode + "/" + disable,
        ).toEqual(visible);
      }
    }
  } finally {
    gizmo.dispose();
    input.dispose();
    ref.getHelper().dispose();
  }
});

it("reports the r187 hover, press, move and release event order", () => {
  const { controls, gizmo, input, fire } = fixture(),
    rc = new Three.OrthographicCamera(-1, 1, 1, -1, 0.1, 30),
    target = new Three.Group(),
    scene = new Three.Scene(),
    ref = new Reference(rc);
  rc.position.z = 4;
  ref.attach(target);
  scene.add(target, rc, ref.getHelper());
  scene.updateMatrixWorld(true);
  const pointer = (x: number, y: number, button: number) =>
    ({ x, y, button }) as Parameters<Reference["pointerHover"]>[0];
  let rx = 0;
  for (let x = 0.02; x < 1; x += 0.02) {
    ref.pointerHover(pointer(x, 0, -1));
    if (ref.axis === "X") {
      rx = x;
      break;
    }
  }
  expect(rx).toBeGreaterThan(0);
  ref.axis = null;
  const native: string[] = [],
    reference: string[] = [];
  for (const name of [
    "axis-changed",
    "dragging-changed",
    "change",
    "mouseDown",
    "mouseUp",
    "objectChange",
  ] as const) {
    controls.on(name, () =>
      native.push([name, controls.axis, controls.dragging].join("/")),
    );
    ref.addEventListener(name, () =>
      reference.push([name, ref.axis, ref.dragging].join("/")),
    );
  }
  try {
    fire("pointermove", 0.58, 0);
    ref.pointerHover(pointer(rx, 0, -1));
    fire("pointerdown", 0.58, 0);
    ref.pointerDown(pointer(rx, 0, 0));
    fire("pointermove", 0.77, 0);
    ref.pointerMove(pointer(rx + 0.19, 0, -1));
    fire("pointerup", 0.77, 0);
    ref.pointerUp(pointer(rx + 0.19, 0, 0));
    expect(native).toEqual(reference);
    expect(native.filter((v) => v.startsWith("objectChange"))).toHaveLength(1);
  } finally {
    gizmo.dispose();
    input.dispose();
    ref.getHelper().dispose();
  }
});

it("releases pointer capture once when a mouse-up subscriber ends the gesture", () => {
  const { controls, fire, gizmo, input } = fixture();
  let releases = 0;
  controls.on("mouseUp", () => {
    releases++;
    controls.end();
  });
  fire("pointerdown", 0.58, 0);
  fire("pointerup", 0.58, 0);
  expect(releases).toBe(1);
  expect(controls.dragging).toBe(false);
  expect(input.getPointerCapture(17)).toBeNull();
  gizmo.dispose();
  input.dispose();
});
