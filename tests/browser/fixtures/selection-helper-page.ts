import { SelectionHelper, selectRectangle } from "@fourjs/input";
import { Vector3 } from "@fourjs/math";
import { Group, OrthographicCamera } from "@fourjs/scene";
import { WebGLRenderer } from "three";
import { SelectionHelper as Reference } from "three/addons/interactive/SelectionHelper.js";
const canvas = document.createElement("canvas");
canvas.style.cssText =
  "position:fixed;left:100px;top:80px;width:200px;height:120px";
document.body.append(canvas);
const camera = new OrthographicCamera({
  left: -1,
  right: 1,
  bottom: -1,
  top: 1,
  near: 1,
  far: 10,
});
const node = new Group();
node.transform.position.set(0, 0, -2);
const candidate = { node, boundsMin: new Vector3(), boundsMax: new Vector3() };
const helper = new SelectionHelper(canvas, "native", (rect) => {
  document.body.dataset.hits = String(
    selectRectangle(camera, rect, [candidate]).length,
  );
});
new Reference(new WebGLRenderer({ canvas }), "reference");
document.addEventListener("keydown", () => helper.dispose());
