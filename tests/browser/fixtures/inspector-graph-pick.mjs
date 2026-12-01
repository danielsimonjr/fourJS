import { ShaderGraphInspector } from "fourJS/diagnostics";
import { Scene, OrthographicCamera } from "@fourjs/scene";
import { Mesh } from "@fourjs/render";
import { boxGeometry } from "@fourjs/geometry";
import { NodeMaterial, UnlitMaterial } from "@fourjs/materials";
import * as T from "three/webgpu";
import TSLGraphEditor from "three/addons/inspector/extensions/tsl-graph/TSLGraphEditor.js";

const surface = document.createElement("canvas");
surface.width = 400;
surface.height = 200;
surface.style.cssText =
  "position:fixed;left:20px;top:15px;width:400px;height:200px;z-index:2";
document.body.append(surface);
const host = document.createElement("section");
document.body.append(host);
const editor = new ShaderGraphInspector(host);
const graph = {
  domain: "surface",
  nodes: [{ kind: "constant", type: "vec4", value: [1, 0, 0, 1] }],
  color: 0,
};
const scene = new Scene(),
  camera = new OrthographicCamera({
    left: -2,
    right: 2,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
camera.position.set(0, 0, 4);
camera.updateProjectionMatrix();
const upstream = new T.Scene(),
  eye = new T.OrthographicCamera(-2, 2, 1, -1, 0.1, 10);
eye.position.z = 4;
eye.updateMatrixWorld();
for (const [name, x, z] of [
  ["Left", -1, 0],
  ["Right", 1, 0],
  ["Occluder", 0, 0.5],
  ["Hidden", 0, 0],
]) {
  const registered = name !== "Occluder";
  const material = registered ? new NodeMaterial(graph) : new UnlitMaterial();
  const mesh = new Mesh(
    boxGeometry({ width: 0.82, height: 0.9, depth: 0.25 }),
    material,
  );
  mesh.name = name;
  mesh.position.set(x, 0, z);
  scene.add(mesh);
  if (registered) editor.add(name, graph, () => {});
  const m = registered
    ? new T.MeshBasicNodeMaterial()
    : new T.MeshBasicMaterial();
  m.name = name;
  const referenceMesh = new T.Mesh(new T.BoxGeometry(0.82, 0.9, 0.25), m);
  referenceMesh.position.set(x, 0, z);
  upstream.add(referenceMesh);
}
upstream.updateMatrixWorld(true);
const picker = editor.listenToScene(
  surface,
  () => ({ scene, camera }),
  (hit) => (hit.object.name === "Occluder" ? undefined : hit.object.name),
);
const reference = new T.EventDispatcher();
let expected;
reference.setMaterial = (m) => {
  expected = m?.name;
  reference.dispatchEvent({ type: "change", material: m });
};
TSLGraphEditor.prototype._initPicker.call(reference, {
  getRenderer: () => ({ domElement: surface }),
  getPrimaryPass: () => ({ scene: upstream, camera: eye }),
});
window.graphPickResult = () => ({
  selected: editor.selectedName ?? null,
  expected: expected ?? null,
  object: picker.object?.name ?? null,
  highlighted: scene.children.length === 5,
});
window.endGraphPick = () => {
  picker.dispose();
  editor.dispose();
};
document.body.dataset.graphPicker = "ready";
