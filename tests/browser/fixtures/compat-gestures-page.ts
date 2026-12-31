import {
  BoxGeometry,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
} from "fourJS/compat/three";
import { TrackballControls } from "fourJS/compat/addons/controls/TrackballControls.js";
import { ArcballControls } from "fourJS/compat/addons/controls/ArcballControls.js";
import { DragControls } from "fourJS/compat/addons/controls/DragControls.js";
const surface = document.querySelector("canvas")!;
const camera = new PerspectiveCamera(60, 1.5);
const ortho = new OrthographicCamera(-3, 3, 2, -2);
ortho.position.z = camera.position.z = 5;
const scene = new Scene();
const object = new Mesh(new BoxGeometry());
scene.add(object);
const trackball = new TrackballControls(camera, surface);
trackball.staticMoving = true;
let arcball: ArcballControls | undefined;
let drag: DragControls | undefined;
let id = -1;
surface.addEventListener("pointerdown", (e) => {
  id = e.pointerId;
});
const events: string[] = [];
function listen(control: TrackballControls | ArcballControls | DragControls) {
  for (const type of [
    "start",
    "change",
    "end",
    "hoveron",
    "dragstart",
    "drag",
    "dragend",
  ])
    control.addEventListener(type, () => events.push(type));
}
listen(trackball);
const probe = {
  frame() {
    if (trackball.domElement) trackball.update();
    const control = arcball ?? trackball;
    return {
      events: events.slice(),
      captured: surface.hasPointerCapture(id),
      position: control.object.position.toArray(),
      target: control.target.toArray(),
      zoom: control.object.zoom,
      object: object.position.toArray(),
      cursor: surface.style.cursor,
      touch: surface.style.touchAction,
      children: scene.children.length,
    };
  },
  arc() {
    trackball.dispose();
    events.length = 0;
    arcball = new ArcballControls(ortho, surface, scene);
    arcball.enableAnimations = false;
    listen(arcball);
  },
  drag() {
    arcball?.dispose();
    events.length = 0;
    ortho.position.set(0, 0, 5);
    ortho.quaternion.identity();
    ortho.zoom = 1;
    ortho.updateProjectionMatrix();
    drag = new DragControls([object], ortho, surface);
    listen(drag);
  },
  dispose() {
    drag?.dispose();
  },
};
declare global {
  interface Window {
    gestureProbe: typeof probe;
  }
}
window.gestureProbe = probe;
