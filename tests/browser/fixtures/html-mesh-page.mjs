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
import * as T from "three";
import { HTMLMesh as Reference } from "three/addons/interactive/HTMLMesh.js";
const form = document.createElement("div");
form.style.cssText =
  "position:absolute;width:200px;height:100px;background:rgb(32,64,96);font:14px Arial;color:black;left:30px;top:40px";
form.innerHTML =
  '<div style="height:20px;background:rgb(160,32,80)">Label</div><input type="range" min="0" max="100" value="25" style="display:block;width:100px;height:20px;margin:0;accent-color:#009900"><input type="text" value="Editable" style="display:block;width:100px"><input type="checkbox" style="accent-color:#009900">';
document.body.append(form);
const other = form.cloneNode(true);
other.style.left = "300px";
document.body.append(other);
const native = new HTMLMesh(form),
  ref = new Reference(other);
const group = new InteractiveGroup();
group.add(native);
const ray = new Group();
ray.transform.position.z = 1;
const color = (x, y) => {
  const map = native.material.map,
    bytes = map.data;
  const idx = ((map.height - 1 - y) * map.width + x) * 4;
  return [
    Array.from(bytes.slice(idx, idx + 4)),
    Array.from(
      ref.material.map.image.getContext("2d").getImageData(x, y, 1, 1).data,
    ),
  ];
};
function compareColor(x, y) {
  const [a, b] = color(x, y);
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
  const reference = new T.WebGLRenderer({
      canvas: document.createElement("canvas"),
    }),
    rc = new T.OrthographicCamera(-0.0005, 0.0005, 0.0005, -0.0005, 0.1, 10);
  const scene = new T.Scene().add(ref),
    refTarget = new T.WebGLRenderTarget(1, 1);
  resolveWorldTransforms(group);
  try {
    {
      const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
      await renderer.initialize({ canvas: document.createElement("canvas") });
      const target = new RenderTarget({ width: 1, height: 1 });
      try {
        for (const y of [-0.03, 0.045]) {
          view.transform.position.set(0.08, y, 1);
          rc.position.set(0.08, y, 1);
          renderer.render(
            group,
            [createFullscreenViewport(view)],
            undefined,
            target,
          );
          const actual = new Uint8Array(await renderer.readPixels(target)),
            expected = new Uint8Array(4);
          reference.setRenderTarget(refTarget);
          reference.render(scene, rc);
          reference.readRenderTargetPixels(refTarget, 0, 0, 1, 1, expected);
          if (
            expected[3] !== 255 ||
            expected[0] + expected[1] + expected[2] === 0 ||
            actual.some((v, i) => Math.abs(v - expected[i]) > 2)
          )
            throw Error(
              "Native GUI plane differs from r187: " +
                actual +
                " vs " +
                expected,
            );
        }
      } finally {
        target.dispose();
        renderer.dispose();
      }
    }
  } finally {
    refTarget.dispose();
    reference.dispose();
  }
}
window.compareHTMLMesh = async (gpu) => {
  await compareRendered(gpu);
  const map = native.material.map;
  if (
    map.width !== ref.material.map.image.width ||
    map.height !== ref.material.map.image.height
  )
    throw Error("size");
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
  const controls = Array.from(form.querySelectorAll("input")),
    references = Array.from(other.querySelectorAll("input"));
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
    ref.dispatchEvent({ type: "click", data: { x: u, y: v } });
  }
  send(0, 0.75);
  send(1, 0.5);
  send(2, 0.5);
  if (
    received.length !== 1 ||
    controls[0].value !== references[0].value ||
    !controls[2].checked ||
    !references[2].checked
  )
    throw Error(
      "forwarded controls " +
        received +
        " " +
        controls[0].value +
        " " +
        references[0].value,
    );
  const old = map.version;
  form.style.visibility = other.style.visibility = "hidden";
  form.style.backgroundColor = other.style.backgroundColor = "#00cc44";
  await new Promise((r) => setTimeout(r, 60));
  if (map.version <= old) throw Error("no repaint");
  compareColor(190, 80);
  form.style.display = "none";
  native.update();
  form.style.display = "block";
  native.update();
  compareColor(190, 80);
  native.dispose();
  ref.dispose();
  form.remove();
  other.remove();
  return { range: controls[0].value, texel: colorAfter() };
  function colorAfter() {
    return map.disposed;
  }
};

document.body.dataset.htmlMesh = "ready";
