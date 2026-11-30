import { ParameterInspector } from "fourJS/diagnostics";
import { Group, OrthographicCamera } from "@fourjs/scene";
import * as T from "three";
import { Parameters } from "three/addons/inspector/tabs/Parameters.js";

const camera = new OrthographicCamera({
  left: -2,
  right: 2,
  top: 2,
  bottom: -2,
  near: 0.1,
  far: 100,
});
const node = new Group(),
  eye = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 100),
  other = new T.Group();
const panel = new ParameterInspector(
  document.querySelector("#native"),
  "Scene controls",
);
const setZoom = (value) => {
  camera.zoom = value;
  camera.updateProjectionMatrix();
};
panel
  .addNumber("Zoom", () => camera.zoom, setZoom, { min: 1, max: 5, step: 0.25 })
  .addBoolean(
    "Visible",
    () => node.visible,
    (value) => {
      node.visible = value;
    },
  )
  .addChoice(
    "Layers",
    new Map([
      ["Default", 1],
      ["Overlay", 8],
    ]),
    () => node.layers,
    (value) => {
      node.layers = value;
    },
  )
  .addAction("Reset", () => {
    setZoom(1);
    node.visible = true;
    node.layers = 1;
  });
const tab = new Parameters(),
  group = tab.createGroup("Scene controls");
document.querySelector("#reference").append(tab.content);
const zoom = group.add(eye, "zoom", 1, 5, 0.25);
zoom.onChange(() => eye.updateProjectionMatrix());
group.add(other, "visible");
group.add(other.layers, "mask", { Default: 1, Overlay: 8 });
group.add(
  {
    Reset: () => {
      eye.zoom = 1;
      eye.updateProjectionMatrix();
      other.visible = true;
      other.layers.mask = 1;
    },
  },
  "Reset",
);
window.inspectorState = () => [
  [camera.zoom, camera.projectionMatrix.elements[0], node.visible, node.layers],
  [
    eye.zoom,
    eye.projectionMatrix.elements[0],
    other.visible,
    other.layers.mask,
  ],
];
window.refreshInspector = () => {
  setZoom(4);
  panel.refresh();
};
window.removeInspector = () => panel.dispose();
