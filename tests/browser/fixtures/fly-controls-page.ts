import { FlyControls } from "@fourjs/input";
import { PerspectiveCamera } from "@fourjs/scene";
import { PerspectiveCamera as RefCamera } from "three";
import { FlyControls as RefControls } from "three/addons/controls/FlyControls.js";
const canvas = document.querySelector("canvas")!;
const camera = new PerspectiveCamera(),
  reference = new RefCamera();
const controls = new FlyControls(camera),
  upstream = new RefControls(reference, canvas);
controls.connect(canvas, window);
controls.movementSpeed = upstream.movementSpeed = 2;
controls.rollSpeed = upstream.rollSpeed = 0.8;
declare global {
  interface Window {
    flightFrame: (dt: number, drag?: boolean, auto?: boolean) => number[][];
  }
}
window.flightFrame = (dt, drag, auto) => {
  if (drag !== undefined) controls.dragToLook = upstream.dragToLook = drag;
  if (auto !== undefined) controls.autoForward = upstream.autoForward = auto;
  controls.update(dt);
  upstream.update(dt);
  return [
    [...camera.position.toArray(), ...camera.transform.rotation.toArray()],
    [...reference.position.toArray(), ...reference.quaternion.toArray()],
  ];
};
