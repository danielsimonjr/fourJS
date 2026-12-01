import "./css-overlay-ownership.mjs";
import {
  CSS2DObject,
  CSS2DRenderer,
  CSS3DObject,
  CSS3DRenderer,
  CSS3DSprite,
} from "fourJS";
import { Group, PerspectiveCamera, OrthographicCamera } from "@fourjs/scene";
import * as Three from "three";
import * as Flat from "three/addons/renderers/CSS2DRenderer.js";
import * as Spatial from "three/addons/renderers/CSS3DRenderer.js";

const delta: number[] = [];
const defaultOverlay = new CSS2DRenderer();
document.body.appendChild(defaultOverlay.domElement);
defaultOverlay.dispose();
defaultOverlay.domElement.remove();
function box(element: HTMLElement) {
  const { x, y, width, height } = element.getBoundingClientRect();
  return [x, y, width, height];
}
function host() {
  const el = document.createElement("div");
  el.style.position = "absolute";
  el.style.inset = "0";
  document.body.append(el);
  return el;
}
function label() {
  const el = document.createElement("span");
  el.style.width = "2px";
  el.style.height = "3px";
  return el;
}
for (const ortho of [false, true]) {
  const camera = ortho
    ? new OrthographicCamera({
        left: -8,
        right: 10,
        bottom: -6,
        top: 5,
        near: 1,
        far: 100,
      })
    : new PerspectiveCamera({
        fieldOfView: Math.PI / 3,
        aspect: 1.5,
        near: 1,
        far: 100,
      });
  const refCamera = ortho
    ? new Three.OrthographicCamera(-8, 10, 5, -6, 1, 100)
    : new Three.PerspectiveCamera(60, 1.5, 1, 100);
  camera.position.set(0.2, -0.1, 5);
  refCamera.position.set(0.2, -0.1, 5);
  camera.rotation.set(0, Math.sin(0.12), 0, Math.cos(0.12));
  refCamera.quaternion.set(0, Math.sin(0.12), 0, Math.cos(0.12));
  for (const mode of ["flat", "panel", "sprite"]) {
    const a = host(),
      b = host(),
      el = label(),
      refEl = label();
    const scene = new Group(),
      ref = new Three.Scene();
    const renderer =
      mode === "flat"
        ? new CSS2DRenderer({ element: a })
        : new CSS3DRenderer({ element: a });
    const compare =
      mode === "flat"
        ? new Flat.CSS2DRenderer({ element: b })
        : new Spatial.CSS3DRenderer({ element: b });
    const node =
      mode === "flat"
        ? new CSS2DObject(el)
        : mode === "panel"
          ? new CSS3DObject(el)
          : new CSS3DSprite(el);
    const upstream =
      mode === "flat"
        ? new Flat.CSS2DObject(refEl)
        : mode === "panel"
          ? new Spatial.CSS3DObject(refEl)
          : new Spatial.CSS3DSprite(refEl);
    if (node instanceof CSS2DObject && upstream instanceof Flat.CSS2DObject) {
      node.center.set(0.2, 0.8);
      upstream.center.set(0.2, 0.8);
    }
    if ("rotation2D" in node && "rotation2D" in upstream) {
      node.rotation2D = 0.4;
      upstream.rotation2D = 0.4;
    }
    node.position.set(2, -1, -7);
    upstream.position.set(2, -1, -7);
    scene.rotation.set(0, 0, Math.sin(0.24), Math.cos(0.24));
    ref.quaternion.set(0, 0, Math.sin(0.24), Math.cos(0.24));
    node.scale.set(0.8, 1.3, 1);
    upstream.scale.set(0.8, 1.3, 1);
    scene.add(node);
    ref.add(upstream);
    renderer.setSize(300, 200);
    compare.setSize(300, 200);
    const actualHooks: string[] = [],
      referenceHooks: string[] = [];
    function record(
      list: string[],
      phase: string,
      element: HTMLElement,
      argsMatch: boolean,
    ) {
      list.push(
        [
          phase,
          element.isConnected,
          element.style.display,
          Boolean(element.style.transform),
          argsMatch,
        ].join(","),
      );
    }
    node.onBeforeRender = (r, s, c) =>
      record(
        actualHooks,
        "before",
        el,
        r === renderer && s === scene && c === camera,
      );
    node.onAfterRender = (r, s, c) =>
      record(
        actualHooks,
        "after",
        el,
        r === renderer && s === scene && c === camera,
      );
    upstream.onBeforeRender = (r, s, c) =>
      record(
        referenceHooks,
        "before",
        refEl,
        r === compare && s === ref && c === refCamera,
      );
    upstream.onAfterRender = (r, s, c) =>
      record(
        referenceHooks,
        "after",
        refEl,
        r === compare && s === ref && c === refCamera,
      );
    for (const tiled of [false, true]) {
      if (tiled) {
        camera.setViewOffset(600, 400, 100, 75, 300, 200);
        refCamera.setViewOffset(600, 400, 100, 75, 300, 200);
      } else {
        camera.clearViewOffset();
        refCamera.clearViewOffset();
      }
      for (const range of [
        "negative-one-to-one",
        "zero-to-one",
        "reversed-zero-to-one",
      ] as const) {
        camera.updateProjectionMatrix(range);
        renderer.render(scene, camera);
        compare.render(ref, refCamera);
        const actual = box(el),
          expected = box(refEl);
        if (!el.isConnected || expected[2] <= 0)
          throw Error(
            [
              mode,
              ortho,
              tiled,
              range,
              el.isConnected,
              expected,
              el.outerHTML,
              refEl.outerHTML,
            ].join("|"),
          );
        delta.push(...actual.map((v, i) => Math.abs(v - expected[i])));
      }
    }
    scene.visible = ref.visible = false;
    renderer.render(scene, camera);
    compare.render(ref, refCamera);
    scene.visible = ref.visible = true;
    node.layers = 0;
    upstream.layers.mask = 0;
    renderer.render(scene, camera);
    compare.render(ref, refCamera);
    if (
      actualHooks.length !== 12 ||
      actualHooks.join("|") !== referenceHooks.join("|")
    )
      throw Error(
        "Visible CSS callback order or mounting differed for " +
          mode +
          ": " +
          JSON.stringify([actualHooks, referenceHooks]),
      );
    scene.remove(node);
    if (el.isConnected) throw Error("Detached label remains in overlay");
    renderer.dispose();
    a.remove();
    b.remove();
  }
}
document.body.dataset.delta = String(Math.max(...delta));

// Compare the browser's actual hit-test ordering at the center of overlapping elements.
for (const flat of [true, false]) {
  const nativeHost = host(),
    refHost = host();
  const world = new Group(),
    refWorld = new Three.Scene();
  const camera = new PerspectiveCamera({
    fieldOfView: Math.PI / 3,
    aspect: 1.5,
    near: 1,
    far: 40,
  });
  const refCamera = new Three.PerspectiveCamera(60, 1.5, 1, 40);
  const renderer = flat
    ? new CSS2DRenderer({ element: nativeHost })
    : new CSS3DRenderer({ element: nativeHost });
  const compare = flat
    ? new Flat.CSS2DRenderer({ element: refHost })
    : new Spatial.CSS3DRenderer({ element: refHost });
  renderer.setSize(300, 200);
  compare.setSize(300, 200);
  const labels = [],
    refs = [];
  for (const [name, z] of [
    ["near", -3],
    ["far", -6],
    ["middle", -4],
  ] as const) {
    const a = label(),
      b = label();
    for (const e of [a, b]) {
      e.dataset.label = name;
      e.style.width = "8px";
      e.style.height = "8px";
    }
    const n = flat ? new CSS2DObject(a) : new CSS3DObject(a),
      r = flat ? new Flat.CSS2DObject(b) : new Spatial.CSS3DObject(b);
    n.position.set(0, 0, z);
    r.position.set(0, 0, z);
    world.add(n);
    refWorld.add(r);
    labels.push(n);
    refs.push(r);
  }
  for (const phase of ["initial", "order", "hidden", "culled"]) {
    if (phase === "order" && labels[1] instanceof CSS2DObject) {
      labels[1].renderOrder = 4;
      refs[1].renderOrder = 4;
    }
    if (phase === "hidden") labels[0].visible = refs[0].visible = false;
    if (phase === "culled") {
      labels[2].layers = 0;
      refs[2].layers.mask = 0;
    }
    renderer.render(world, camera);
    compare.render(refWorld, refCamera);
    const hits = (container: HTMLElement) =>
      document
        .elementsFromPoint(150, 100)
        .filter(
          (e) =>
            container.contains(e) &&
            e instanceof HTMLElement &&
            e.dataset.label,
        )
        .map((e) => (e as HTMLElement).dataset.label);
    const native = hits(nativeHost),
      upstream = hits(refHost);
    if (!upstream.length || native.join() !== upstream.join())
      throw Error(
        "CSS hit order differs: " +
          JSON.stringify([flat, phase, native, upstream]),
      );
  }
  renderer.dispose();
  nativeHost.remove();
  refHost.remove();
}
