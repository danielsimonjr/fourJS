import { expect, it } from "vitest";
import { PerspectiveCamera } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import { PointerLockControls } from "../src/pointer-lock-controls.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

class LockDocument extends EventTarget {
  pointerLockElement: unknown = null;
  set(element: unknown) {
    this.pointerLockElement = element;
    this.dispatchEvent(new Event("pointerlockchange"));
  }
  exitPointerLock() {
    this.set(null);
  }
  move(x: number, y: number) {
    this.dispatchEvent(
      Object.assign(new Event("mousemove"), { movementX: x, movementY: y }),
    );
  }
}
function surface(ownerDocument = new LockDocument()) {
  return {
    ownerDocument,
    raw: false,
    requestPointerLock(options: { unadjustedMovement: boolean }) {
      this.raw = options.unadjustedMovement;
      ownerDocument.set(this);
    },
  };
}
it("matches r187 mouse look and keyboard-style movement, including clamped pitch", async () => {
  const r187 = recording.inOrder("mouse look and keyboard-style movement");

  const host = surface(),
    camera = new PerspectiveCamera();
  const native = new PointerLockControls(camera, host);
  native.pointerSpeed = 1.3;
  native.minPolarAngle = 0.15;
  native.maxPolarAngle = 2.9;
  let changes = 0;
  native.on("change", () => changes++);
  host.ownerDocument.move(22, 40);
  await native.lock(true);
  expect(host.raw).toBe(true);
  for (const [x, y] of [
    [42, -39],
    [12, 3000],
    [-220, -2700],
    [80, 150],
  ]) {
    host.ownerDocument.move(x, y);
    native.moveRight(0.4);
    native.moveForward(0.7);
    const close = (values: number[]) => values.map((v) => expect.closeTo(v, 8));
    expect(native.getDirection(new Vector3()).toArray()).toEqual(
      close(r187("direction")),
    );
    expect(camera.position.toArray()).toEqual(close(r187("position")));
  }
  expect(changes).toBe(4);
  native.enabled = false;
  const saved = camera.position.clone();
  native.moveRight(4);
  native.moveForward(4);
  host.ownerDocument.move(30, 90);
  expect(camera.position.toArray()).toEqual(saved.toArray());
  expect(changes).toBe(4);
  native.dispose();
});
it("tracks external lock changes, reconnects, and only releases its own surface", async () => {
  const doc = new LockDocument(),
    a = surface(doc),
    b = surface(doc);
  const c = new PointerLockControls(new PerspectiveCamera());
  await expect(c.lock()).rejects.toThrow("Connect");
  const events: string[] = [];
  for (const name of ["lock", "unlock", "error"] as const)
    c.on(name, () => events.push(name));
  c.connect(a);
  c.connect(a);
  doc.set(a);
  doc.set(a);
  expect(c.isLocked).toBe(true);
  c.connect(b);
  expect(doc.pointerLockElement).toBe(null);
  doc.set(a);
  c.unlock();
  expect(doc.pointerLockElement).toBe(a);
  doc.dispatchEvent(new Event("pointerlockerror"));
  await c.lock();
  c.unlock();
  c.disconnect();
  c.dispose();
  doc.set(b);
  expect(events).toEqual(["lock", "unlock", "error", "lock", "unlock"]);
});

it("matches scaled strafing and forward travel on authored ground planes", () => {
  const r187 = recording.inOrder("scaled strafing and forward travel");

  const c = new PerspectiveCamera(),
    n = new PointerLockControls(c);
  c.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.6);
  for (const scale of [2, -0.5, 0, 1.25]) {
    c.scale.set(scale, 0.8, 3);
    for (const up of [
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
    ] as const) {
      n.movementUp.set(up[0], up[1], up[2]);
      n.moveRight(-0.75);
      n.moveForward(1.3);
      for (const k of ["x", "y", "z"] as const)
        expect(c.position[k]).toBeCloseTo(r187("position"), 12);
    }
  }
});

it("releases an outstanding lock if the browser grants permission after disposal", async () => {
  const doc = new LockDocument();
  const host = {
    ownerDocument: doc,
    async requestPointerLock() {
      await Promise.resolve();
      doc.set(this);
    },
  };
  const controls = new PointerLockControls(new PerspectiveCamera(), host);
  const pending = controls.lock();
  controls.dispose();
  await pending;
  expect(doc.pointerLockElement).toBeNull();
  expect(controls.isLocked).toBe(false);
});
