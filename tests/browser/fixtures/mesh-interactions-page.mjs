import { InteractionManager, InteractiveGroup } from "fourJS";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, HTMLTexture } from "@fourjs/render";
import { OrthographicCamera, Group } from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/mesh-interactions-page.json" with { type: "json" };

const reference = recordedPage(recording);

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
const button = document.createElement("button");
button.style.cssText = "width:60px;height:30px";
host.append(button);
button.textContent = "Native";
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
const matrices = [button.style.transform, reference("transform")].map(
  (transform) => Array.from(new DOMMatrix(transform).toFloat64Array()),
);
document.body.dataset.delta = String(
  Math.max(...matrices[0].map((n, i) => Math.abs(n - matrices[1][i]))),
);
const events = [];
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
    events.push([e.type, e.data.x, e.data.y]);
});
group.listenToPointerEvents(canvas, camera);
const ray = new Group();
ray.transform.position.set(0.5, 0.5, 0);
window.runHits = () => {
  for (const type of ["move", "selectstart", "selectend", "select"]) {
    group.onXRControllerEvent(type, ray);
  }
  return [events, reference("events")];
};
