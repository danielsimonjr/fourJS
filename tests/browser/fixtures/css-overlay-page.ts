import "./css-overlay-ownership.mjs";
import {
  CSS2DObject,
  CSS2DRenderer,
  CSS3DObject,
  CSS3DRenderer,
  CSS3DSprite,
} from "fourJS";
import { Group, PerspectiveCamera, OrthographicCamera } from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/css-overlay-page.json" with { type: "json" };

const recorded = recordedPage(recording);
const r187 = recorded.inOrder("page");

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
  camera.position.set(0.2, -0.1, 5);
  camera.rotation.set(0, Math.sin(0.12), 0, Math.cos(0.12));
  for (const mode of ["flat", "panel", "sprite"]) {
    const a = host(),
      el = label();
    const scene = new Group();
    const renderer =
      mode === "flat"
        ? new CSS2DRenderer({ element: a })
        : new CSS3DRenderer({ element: a });
    const node =
      mode === "flat"
        ? new CSS2DObject(el)
        : mode === "panel"
          ? new CSS3DObject(el)
          : new CSS3DSprite(el);
    if (node instanceof CSS2DObject) node.center.set(0.2, 0.8);
    if ("rotation2D" in node) node.rotation2D = 0.4;
    node.position.set(2, -1, -7);
    scene.rotation.set(0, 0, Math.sin(0.24), Math.cos(0.24));
    node.scale.set(0.8, 1.3, 1);
    scene.add(node);
    renderer.setSize(300, 200);
    const actualHooks: string[] = [];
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
    for (const tiled of [false, true]) {
      if (tiled) {
        camera.setViewOffset(600, 400, 100, 75, 300, 200);
      } else {
        camera.clearViewOffset();
      }
      for (const range of [
        "negative-one-to-one",
        "zero-to-one",
        "reversed-zero-to-one",
      ] as const) {
        camera.updateProjectionMatrix(range);
        renderer.render(scene, camera);
        const actual = box(el),
          expected = r187("box");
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
            ].join("|"),
          );
        delta.push(...actual.map((v, i) => Math.abs(v - expected[i])));
      }
    }
    scene.visible = false;
    renderer.render(scene, camera);
    scene.visible = true;
    node.layers = 0;
    renderer.render(scene, camera);
    const expectedHooks = r187("hooks");
    if (
      actualHooks.length !== 12 ||
      actualHooks.join("|") !== expectedHooks.join("|")
    )
      throw Error(
        "Visible CSS callback order or mounting differed for " +
          mode +
          ": " +
          JSON.stringify([actualHooks, expectedHooks]),
      );
    scene.remove(node);
    if (el.isConnected) throw Error("Detached label remains in overlay");
    renderer.dispose();
    a.remove();
  }
}
document.body.dataset.delta = String(Math.max(...delta));

// Compare the browser's actual hit-test ordering at the center of overlapping elements.
for (const flat of [true, false]) {
  const nativeHost = host();
  const world = new Group();
  const camera = new PerspectiveCamera({
    fieldOfView: Math.PI / 3,
    aspect: 1.5,
    near: 1,
    far: 40,
  });
  const renderer = flat
    ? new CSS2DRenderer({ element: nativeHost })
    : new CSS3DRenderer({ element: nativeHost });
  renderer.setSize(300, 200);
  const labels = [];
  for (const [name, z] of [
    ["near", -3],
    ["far", -6],
    ["middle", -4],
  ] as const) {
    const a = label();
    a.dataset.label = name;
    a.style.width = "8px";
    a.style.height = "8px";
    const n = flat ? new CSS2DObject(a) : new CSS3DObject(a);
    n.position.set(0, 0, z);
    world.add(n);
    labels.push(n);
  }
  for (const phase of ["initial", "order", "hidden", "culled"]) {
    if (phase === "order" && labels[1] instanceof CSS2DObject) {
      labels[1].renderOrder = 4;
    }
    if (phase === "hidden") {
      labels[0].visible = false;
    }
    if (phase === "culled") {
      labels[2].layers = 0;
    }
    renderer.render(world, camera);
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
      upstream = r187("hits");
    if (!upstream.length || native.join() !== upstream.join())
      throw Error(
        "CSS hit order differs: " +
          JSON.stringify([flat, phase, native, upstream]),
      );
  }
  renderer.dispose();
  nativeHost.remove();
}
