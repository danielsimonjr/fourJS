import { HTMLMesh, InteractiveGroup } from "fourJS";
import {
  Group,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { WebglRenderer } from "@fourjs/render-webgl";
import { RenderTarget } from "@fourjs/render";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/html-mesh-page.json" with { type: "json" };

const recorded = recordedPage(recording);
const r187 = recorded.inOrder("gui");
const form = document.createElement("div");
form.style.cssText =
  "position:absolute;width:200px;height:100px;background:rgb(32,64,96);font:14px Arial;color:black;left:30px;top:40px";
form.innerHTML =
  '<div style="height:20px;background:rgb(160,32,80)">Label</div><input type="range" min="0" max="100" value="25" style="display:block;width:100px;height:20px;margin:0;accent-color:#009900"><input type="text" value="Editable" style="display:block;width:100px"><input type="checkbox" style="accent-color:#009900">';
document.body.append(form);
const native = new HTMLMesh(form);
const group = new InteractiveGroup();
group.add(native);
const ray = new Group();
ray.transform.position.z = 1;
const color = (x, y) => {
  const map = native.material.map,
    bytes = map.data;
  const idx = ((map.height - 1 - y) * map.width + x) * 4;
  return Array.from(bytes.slice(idx, idx + 4));
};
function compareColor(x, y) {
  const a = color(x, y);
  const b = r187("texel");
  if (a.some((v, i) => Math.abs(v - b[i]) > 1))
    throw Error("Texel " + x + "," + y + " differs: " + a + " vs " + b);
}
async function compareRendered(gpu) {
  const view = new OrthographicCamera({
    left: -0.0005,
    right: 0.0005,
    top: 0.0005,
    bottom: -0.0005,
    near: 0.1,
    far: 10,
  });
  resolveWorldTransforms(group);
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 1, height: 1 });
  try {
    for (const y of [-0.03, 0.045]) {
      view.transform.position.set(0.08, y, 1);
      renderer.render(
        group,
        [createFullscreenViewport(view)],
        undefined,
        target,
      );
      const actual = new Uint8Array(await renderer.readPixels(target));
      const expected = r187("rendered");
      if (
        actual[3] !== 255 ||
        actual[0] + actual[1] + actual[2] === 0 ||
        actual.some((v, i) => Math.abs(v - expected[i]) > 2)
      )
        throw Error(
          "Native GUI plane differs from r187: " + actual + " vs " + expected,
        );
    }
  } finally {
    target.dispose();
    renderer.dispose();
  }
}
window.compareHTMLMesh = async (gpu) => {
  await compareRendered(gpu);
  const map = native.material.map;
  const [width, height] = r187("size");
  if (map.width !== width || map.height !== height) throw Error("size");
  const p = native.geometry.bounds.max;
  if (Math.abs(p.x - 0.1) > 1e-7 || Math.abs(p.y - 0.05) > 1e-7)
    throw Error("plane size");
  for (const [x, y] of [
    [190, 80],
    [180, 5],
    [33, 30],
    [11, 12],
  ])
    compareColor(x, y);
  const controls = Array.from(form.querySelectorAll("input"));
  const received = [];
  controls[0].addEventListener("input", () => received.push("input"));
  function send(i, fraction) {
    const b = controls[i].getBoundingClientRect(),
      r = form.getBoundingClientRect();
    const u = (b.left + b.width * fraction - r.left) / r.width,
      v = (b.top + b.height / 2 - r.top) / r.height;
    ray.transform.position.set((u - 0.5) * 0.2, (0.5 - v) * 0.1, 1);
    group.onXRControllerEvent("select", ray);
    if (i === 1 && document.activeElement !== controls[1])
      throw Error("native focus");
  }
  send(0, 0.75);
  send(1, 0.5);
  send(2, 0.5);
  const expected = r187("controls");
  if (
    received.length !== 1 ||
    controls[0].value !== expected.range ||
    controls[2].checked !== expected.checked ||
    !controls[2].checked
  )
    throw Error(
      "forwarded controls " +
        received +
        " " +
        controls[0].value +
        " " +
        expected.range,
    );
  const old = map.version;
  form.style.visibility = "hidden";
  form.style.backgroundColor = "#00cc44";
  await new Promise((r) => setTimeout(r, 60));
  if (map.version <= old) throw Error("no repaint");
  compareColor(190, 80);
  form.style.display = "none";
  native.update();
  form.style.display = "block";
  native.update();
  compareColor(190, 80);
  native.dispose();
  form.remove();
  return { range: controls[0].value, texel: colorAfter() };
  function colorAfter() {
    return map.disposed;
  }
};

document.body.dataset.htmlMesh = "ready";
