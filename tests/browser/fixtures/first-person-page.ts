import { FirstPersonControls } from "@fourjs/input";
import { Vector3 } from "@fourjs/math";
import { PerspectiveCamera } from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/first-person-page.json" with { type: "json" };
const canvas = document.querySelector("canvas")!,
  camera = new PerspectiveCamera();
camera.position.set(0, 2, 4);
const native = new FirstPersonControls(camera);
native.connect(canvas, window);
native.lookAt(new Vector3(1, 4, -8));
declare global {
  interface Window {
    personFrame: (dt: number, mode?: number) => number[][];
  }
}
// The controls accumulate state, so the frames form one sequence.
const r187 = recordedPage(recording).inOrder("frames");
window.personFrame = (dt, mode) => {
  native.lookSpeed = 1.5;
  native.movementSpeed = 3;
  if (mode === 1) {
    native.constrainVertical = true;
    native.verticalMin = 0.4;
    native.verticalMax = 2.1;
    native.heightSpeed = true;
    native.heightMax = 5;
    native.heightCoef = 1.2;
  }
  if (mode === 2) {
    native.lookVertical = false;
    native.autoForward = true;
  }
  native.update(dt);
  return [
    [...camera.position.toArray(), ...camera.rotation.toArray()],
    r187("pose"),
  ];
};
