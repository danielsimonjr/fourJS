import { FlyControls } from "@fourjs/input";
import { PerspectiveCamera } from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/fly-controls-page.json" with { type: "json" };

// One page plays one input sequence, so the frames have a fixed order.
const r187 = recordedPage(recording).inOrder("frames");

const canvas = document.querySelector("canvas")!;
const camera = new PerspectiveCamera();
const controls = new FlyControls(camera);
controls.connect(canvas, window);
controls.movementSpeed = 2;
controls.rollSpeed = 0.8;
declare global {
  interface Window {
    flightFrame: (dt: number, drag?: boolean, auto?: boolean) => number[][];
  }
}
window.flightFrame = (dt, drag, auto) => {
  if (drag !== undefined) controls.dragToLook = drag;
  if (auto !== undefined) controls.autoForward = auto;
  controls.update(dt);
  return [
    [...camera.position.toArray(), ...camera.transform.rotation.toArray()],
    r187<number[]>("transform"),
  ];
};
