import * as T from "three";
import { InteractionManager as ThreeManager } from "three/addons/interaction/InteractionManager.js";
import { InteractiveGroup as ThreeGroup } from "three/addons/interactive/InteractiveGroup.js";
import { InteractionManager, InteractiveGroup } from "fourJS";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, HTMLTexture } from "@fourjs/render";
import { OrthographicCamera, Group } from "@fourjs/scene";

const host = document.createElement("div"),
  canvas = document.createElement("canvas");
host.style.cssText =
  "position:absolute;left:40px;top:20px;width:200px;height:160px";
canvas.style.cssText = "width:200px;height:160px";
document.body.append(host);
host.append(canvas);
Object.assign(host, {
  requestPaint() {},
  captureElementImage() {},
  getElementImageDefaultSize() {},
});
const button = document.createElement("button"),
  compareButton = document.createElement("button");
for (const el of [button, compareButton]) {
  el.style.cssText = "width:60px;height:30px";
  host.append(el);
}
button.textContent = "Native";
compareButton.style.pointerEvents = "none";
button.onclick = () => {
  document.body.dataset.clicked = "yes";
  button.style.pointerEvents = "none";
};
const texture = new HTMLTexture(button),
  geometry = new BufferGeometry({
    positions: [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
    indices: [0, 1, 2, 0, 2, 3],
    uvs: [0, 0, 1, 0, 1, 1, 0, 1],
  });
const mesh = new Mesh(geometry, new UnlitMaterial({ map: texture }));
mesh.transform.position.z = -3;
const camera = new OrthographicCamera({
  left: -2,
  right: 2,
  top: 2,
  bottom: -2,
  near: 1,
  far: 10,
});
camera.updateProjectionMatrix();
const group = new InteractiveGroup();
group.add(mesh);
const m = new InteractionManager().add(mesh).connect(canvas, camera);
m.update();
const refCamera = new T.OrthographicCamera(-2, 2, 2, -2, 1, 10);
const refMesh = new T.Mesh(
  new T.PlaneGeometry(2, 2),
  new T.MeshBasicMaterial({ map: new T.HTMLTexture(compareButton) }),
);
refMesh.position.z = -3;
refMesh.updateMatrixWorld();
const refGroup = new ThreeGroup();
refGroup.add(refMesh);
refGroup.updateMatrixWorld();
const refManager = new ThreeManager();
refManager.add(refMesh);
refManager.connect({ domElement: canvas }, refCamera);
refManager.update();
const matrices = [button, compareButton].map((e) =>
  Array.from(new DOMMatrix(e.style.transform).toFloat64Array()),
);
document.body.dataset.delta = String(
  Math.max(...matrices[0].map((n, i) => Math.abs(n - matrices[1][i]))),
);
const recorded = [[], []];
for (const type of [
  "click",
  "mousemove",
  "mousedown",
  "mouseup",
  "pointermove",
  "pointerdown",
  "pointerup",
])
  refMesh.addEventListener(type, (e) =>
    recorded[1].push([e.type, e.data.x, e.data.y]),
  );
mesh.on("surfaceinteraction", (e) => {
  if (
    [
      "click",
      "mousemove",
      "mousedown",
      "mouseup",
      "pointermove",
      "pointerdown",
      "pointerup",
    ].includes(e.type)
  )
    recorded[0].push([e.type, e.data.x, e.data.y]);
});
group.listenToPointerEvents(canvas, camera);
refGroup.listenToPointerEvents({ domElement: canvas }, refCamera);
const ray = new Group();
ray.transform.position.set(0.5, 0.5, 0);
const refRay = new T.Group();
refRay.position.set(0.5, 0.5, 0);
refRay.updateMatrixWorld();
refGroup.listenToXRControllerEvents(refRay);
window.runHits = () => {
  for (const type of ["move", "selectstart", "selectend", "select"]) {
    group.onXRControllerEvent(type, ray);
    refRay.dispatchEvent({ type });
  }
  return recorded;
};
