import { SelectionHelper, selectRectangle } from "@fourjs/input";
import { Vector3 } from "@fourjs/math";
import { Group, OrthographicCamera } from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/selection-helper-page.json" with { type: "json" };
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
/** `[left, top, width, height, display, pointerEvents]` of one marquee. */
type Marquee = string[];
const r187 = recordedPage(recording).inOrder("marquee");
// The styles of r187's marquee after each pointer move, in order.
Object.assign(window, {
  referenceMarquee: () => r187<Marquee>("style"),
});
document.addEventListener("keydown", () => helper.dispose());
