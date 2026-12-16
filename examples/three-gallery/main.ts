import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { forms } from "./forms.js";
import { motion } from "./motion.js";
import { fields } from "./fields.js";

const groups = { Geometry: forms, Motion: motion, Fields: fields };
const studies = Object.values(groups).flat();
const nav = document.querySelector("nav")!;
const search = document.querySelector<HTMLInputElement>("input[type=search]")!;
const slider = document.querySelector<HTMLInputElement>("input[type=range]")!;
const play = document.querySelector<HTMLButtonElement>("#play")!;
const canvas = document.querySelector("canvas")!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setClearColor(0x090f1d);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(0, 1, 7);
const orbit = new OrbitControls(camera, canvas);
orbit.enablePan = false;
orbit.minDistance = 3;
orbit.maxDistance = 16;
const scene = new THREE.Scene();
let seconds = 0;
let paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
let update: (time: number, value: number) => void;

for (const [group, items] of Object.entries(groups)) {
  const block = document.createElement("div");
  const heading = document.createElement("h2");
  heading.textContent = group;
  block.append(heading);
  for (const item of items) {
    const link = document.createElement("a");
    link.href = "#" + item.id;
    link.textContent = item.title;
    block.append(link);
  }
  nav.append(block);
}
search.oninput = () => {
  const query = search.value.trim().toLowerCase();
  for (const block of nav.querySelectorAll("div")) {
    for (const link of block.querySelectorAll("a")) {
      link.hidden = !link.textContent.toLowerCase().includes(query);
    }
    block.hidden = !block.querySelector("a:not([hidden])");
  }
  document.querySelector<HTMLElement>("aside p")!.hidden =
    !!nav.querySelector("a:not([hidden])");
};

function draw() {
  update(seconds, slider.valueAsNumber / 100);
  renderer.render(scene, camera);
}
function reset() {
  seconds = 0;
  slider.value = "50";
  orbit.reset();
  draw();
}
function select() {
  const item =
    studies.find((entry) => entry.id === location.hash.slice(1)) ?? studies[0];
  const active = nav.querySelector<HTMLAnchorElement>(
    'a[href="#' + item.id + '"]',
  )!;
  nav.querySelector("[aria-current]")?.removeAttribute("aria-current");
  active.setAttribute("aria-current", "page");
  active.scrollIntoView({ block: "nearest", inline: "nearest" });
  document.querySelector("small")!.textContent =
    active.parentElement!.querySelector("h2")!.textContent +
    " / " +
    String(studies.indexOf(item) + 1).padStart(2, "0");
  document.querySelector("h1")!.textContent = item.title;
  document.querySelector("header p")!.textContent = item.description;
  document.querySelector("label span")!.textContent = item.control;
  document.title = item.title + " · fourJS × Three.js";
  const resources = new Set<
    THREE.BufferGeometry | THREE.Material | THREE.InstancedMesh
  >();
  scene.traverse((node) => {
    if (
      node instanceof THREE.Mesh ||
      node instanceof THREE.Points ||
      node instanceof THREE.Line
    ) {
      const drawable: THREE.Mesh | THREE.Line | THREE.Points = node;
      resources.add(drawable.geometry);
      for (const material of [drawable.material].flat())
        resources.add(material);
      if (node instanceof THREE.InstancedMesh) resources.add(node);
    }
  });
  for (const resource of resources) resource.dispose();
  scene.clear();
  const key = new THREE.DirectionalLight(0xfff3df, 3);
  key.position.set(4, 6, 5);
  scene.add(key, new THREE.HemisphereLight(0xe1efff, 0x676192, 2));
  update = item.create(scene);
  reset();
}
window.onhashchange = select;
select();
new ResizeObserver(() => {
  const { clientWidth: w, clientHeight: h } = canvas;
  if (!w || !h) return;
  camera.aspect = w / h;
  camera.zoom = Math.min(1, camera.aspect);
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setSize(w, h, false);
  draw();
}).observe(canvas);
orbit.addEventListener("change", () => renderer.render(scene, camera));
slider.oninput = draw;
document.querySelector<HTMLButtonElement>("#reset")!.onclick = reset;
let last = performance.now();
function tick(now: number) {
  seconds += Math.min(0.1, Math.max(0, now - last) / 1000);
  last = now;
  draw();
}
function playback() {
  play.textContent = paused ? "Play" : "Pause";
  last = performance.now();
  renderer.setAnimationLoop(paused ? null : tick);
}
play.onclick = () => {
  paused = !paused;
  playback();
};
playback();
