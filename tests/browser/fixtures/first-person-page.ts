import { FirstPersonControls } from "@fourjs/input";
import { Vector3 } from "@fourjs/math";
import { PerspectiveCamera } from "@fourjs/scene";
import { PerspectiveCamera as ReferenceCamera } from "three";
import { FirstPersonControls as ReferenceControls } from "three/addons/controls/FirstPersonControls.js";
const canvas = document.querySelector("canvas")!,
  camera = new PerspectiveCamera(),
  reference = new ReferenceCamera();
camera.position.set(0, 2, 4);
reference.position.set(0, 2, 4);
const native = new FirstPersonControls(camera),
  upstream = new ReferenceControls(reference, canvas);
native.connect(canvas, window);
native.lookAt(new Vector3(1, 4, -8));
upstream.lookAt(1, 4, -8);
declare global {
  interface Window {
    personFrame: (dt: number, mode?: number) => number[][];
  }
}
window.personFrame = (dt, mode) => {
  for (const c of [native, upstream]) {
    c.lookSpeed = 1.5;
    c.movementSpeed = 3;
    if (mode === 1) {
      c.constrainVertical = true;
      c.verticalMin = 0.4;
      c.verticalMax = 2.1;
      c.heightSpeed = true;
      c.heightMax = 5;
      c.heightCoef = 1.2;
    }
    if (mode === 2) {
      c.lookVertical = false;
      c.autoForward = true;
    }
  }
  native.update(dt);
  upstream.update(dt);
  return [
    [...camera.position.toArray(), ...camera.rotation.toArray()],
    [...reference.position.toArray(), ...reference.quaternion.toArray()],
  ];
};
