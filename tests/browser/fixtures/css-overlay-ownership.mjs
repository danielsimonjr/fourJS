import * as Native from "fourJS";
import { Group, PerspectiveCamera } from "@fourjs/scene";
import * as Three from "three";
import * as Flat from "three/addons/renderers/CSS2DRenderer.js";
import * as Spatial from "three/addons/renderers/CSS3DRenderer.js";

// Render the same sequence twice so browser hit tests inspect one stage at a time.
function overlayOwnership(reference) {
  const flat = reference ? Flat : Native,
    spatial = reference ? Spatial : Native;
  const scene = reference ? new Three.Scene() : new Group();
  const camera = reference
    ? new Three.PerspectiveCamera(60, 1, 0.1, 20)
    : new PerspectiveCamera({
        fieldOfView: Math.PI / 3,
        aspect: 1,
        near: 0.1,
        far: 20,
      });
  const stage = document.createElement("div");
  document.body.append(stage);
  stage.style.cssText =
    "position:absolute;inset:0;width:100px;height:100px;isolation:isolate";
  const hosts = ["labels", "panels"].map((name) => {
    const el = document.createElement("div");
    el.dataset.host = name;
    el.style.cssText = "position:absolute;inset:0;isolation:isolate";
    stage.append(el);
    return el;
  });
  const flatA = new flat.CSS2DRenderer({ element: hosts[0] });
  const flatB = new flat.CSS2DRenderer({ element: hosts[0] });
  const panel = new spatial.CSS3DRenderer({ element: hosts[1] });
  const moved = new flat.CSS2DRenderer({ element: hosts[1] });
  const secondPanel = new spatial.CSS3DRenderer({ element: hosts[0] });
  const renderers = [flatA, flatB, panel, moved, secondPanel];
  for (const r of renderers) r.setSize(100, 100);
  const elements = [];
  for (const [name, type, z] of [
    ["a", flat.CSS2DObject, -2],
    ["b", flat.CSS2DObject, -2],
    ["p", spatial.CSS3DObject, -4],
  ]) {
    const el = document.createElement("div");
    el.dataset.item = name;
    el.style.cssText = "left:0;top:0;width:20px;height:20px";
    const obj = new type(el);
    obj.position.z = z;
    scene.add(obj);
    elements.push(el);
  }
  const rows = [];
  function snapshot() {
    rows.push({
      hits: document
        .elementsFromPoint(50, 50)
        .filter((el) => stage.contains(el) && el.dataset.item)
        .map((el) => el.dataset.item),
      hosts: elements.map(
        (el) => el.closest("[data-host]")?.dataset.host ?? null,
      ),
      index: elements.map((el) => el.style.zIndex),
      order: hosts.map((host) =>
        Array.from(
          host.querySelectorAll("[data-item]"),
          (el) => el.dataset.item,
        ),
      ),
    });
  }
  try {
    flatA.render(scene, camera);
    panel.render(scene, camera);
    snapshot();
    hosts[0].style.zIndex = "1";
    snapshot();
    moved.render(scene, camera);
    secondPanel.render(scene, camera);
    snapshot();
    flatA.render(scene, camera);
    flatB.render(scene, camera);
    snapshot();
    // r187 leaves attached labels alone on an empty scene. Native eagerly prunes
    // its own prior frame, but the labels were most recently drawn by flatB.
    flatA.render(reference ? new Three.Scene() : new Group(), camera);
    snapshot();
    flatA.dispose?.();
    snapshot();
  } finally {
    for (const r of renderers) r.dispose?.();
    stage.remove();
  }
  return rows;
}

const actualOwnership = overlayOwnership(false);
const referenceOwnership = overlayOwnership(true);
if (JSON.stringify(actualOwnership) !== JSON.stringify(referenceOwnership))
  throw Error(
    "Shared overlay ownership differs " +
      JSON.stringify({ actualOwnership, referenceOwnership }),
  );
document.body.dataset.ownership = JSON.stringify(actualOwnership);
