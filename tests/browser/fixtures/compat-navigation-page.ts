import { PerspectiveCamera, Vector3 } from "fourJS/compat/three";
import { FlyControls } from "fourJS/compat/addons/controls/FlyControls.js";
import { FirstPersonControls } from "fourJS/compat/addons/controls/FirstPersonControls.js";
import { PointerLockControls } from "fourJS/compat/addons/controls/PointerLockControls.js";

const surface = document.querySelector("canvas")!;
const camera = new PerspectiveCamera();
const fly = new FlyControls(camera, surface);
fly.dragToLook = true;
fly.rollSpeed = 1;
const walk = new FirstPersonControls(camera);
walk.dampingFactor = 1;
walk.lookSpeed = 3;
const lock = new PointerLockControls(camera);
const direction = new Vector3();
let pointer = -1;
surface.addEventListener("pointerdown", (e) => {
  pointer = e.pointerId;
});

const probe = {
  events: [] as string[],
  frame(dt: number) {
    fly.update(dt);
    if (walk.domElement) walk.update(dt);
    return {
      position: camera.position.toArray(),
      direction: lock.getDirection(direction).toArray(),
      captured: surface.hasPointerCapture(pointer),
      touch: surface.style.touchAction,
      locked: lock.isLocked,
    };
  },
  startWalking() {
    fly.dispose();
    camera.position.set(0, 0, 0);
    walk.lookAt(0, 0, -1);
    walk.connect(surface);
  },
  startLock() {
    walk.dispose();
    lock.connect(surface);
    for (const type of ["lock", "change", "unlock", "error"])
      lock.addEventListener(type, () => this.events.push(type));
    surface.addEventListener(
      "click",
      () => {
        void lock
          .lock()
          .catch((error: unknown) => this.events.push(String(error)));
      },
      { once: true },
    );
  },
  dispose() {
    fly.dispose();
    walk.dispose();
    lock.dispose();
  },
};
declare global {
  interface Window {
    navigationProbe: typeof probe;
  }
}
window.navigationProbe = probe;
