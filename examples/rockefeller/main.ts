import { SeededRandom } from "fourJS/core";
import { Material } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { CatmullRomTrajectory } from "fourJS/motion";
import {
  RenderTarget,
  Renderable,
  Texture,
  createBloomPasses,
} from "fourJS/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
  registerSkinningPipeline,
} from "fourJS/render-webgl";
import {
  Scene,
  Group,
  PerspectiveCamera,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "fourJS/scene";
import { buildArchitecture } from "./architecture.js";
import { buildPlaza } from "./plaza.js";
import { buildSkaters } from "./skaters.js";
import { evergreen } from "./evergreen.js";
import { lights } from "./lights.js";
import { garden } from "./garden.js";
import { terrace } from "./terrace.js";
import { rink } from "./ice.js";

const canvas = document.querySelector<HTMLCanvasElement>("#scene")!;
const button = (id: string) =>
  document.querySelector<HTMLButtonElement>("#" + id)!;
const status = document.querySelector<HTMLElement>("#status")!;
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const views = ["plaza", "rink", "garden", "star", "tour"] as const;
type View = (typeof views)[number];

async function start() {
  registerNodeMaterialPipeline();
  registerSkinningPipeline();
  const renderer = new WebglRenderer();
  await renderer.initialize({ canvas, antialias: true });
  const scene = new Scene();
  const parent = new Group();
  const camera = new PerspectiveCamera({
    near: 0.14,
    far: 480,
    fieldOfView: 0.83,
  });
  const viewport = [createFullscreenViewport(camera)];
  viewport[0].clearColor = [0.026, 0.053, 0.13, 1];
  const key = new DirectionalLight({ color: [1, 0.82, 0.64], intensity: 0.94 });
  key.position.set(-24, 26, 19);
  key.lookAt(v(0, 0, 0));
  const fill = new DirectionalLight({ color: [0.5, 0.67, 1], intensity: 0.72 });
  fill.position.set(15, 12, -15);
  fill.lookAt(v(0, 0, 0));
  Object.assign(scene.ambientLight, [0.32, 0.37, 0.47]);
  scene.add(parent, key, fill, camera);
  buildArchitecture(parent);
  const flow = buildPlaza(parent);
  const tree = evergreen(parent);
  const flags = terrace(parent);
  const angels = garden(parent);
  const skate = buildSkaters(parent);
  const ice = rink(scene, renderer);
  const random = new SeededRandom(25);
  const flakes = new Float32Array(7800 * 3);
  for (let i = 0; i < flakes.length; i += 3) {
    flakes[i] = random.nextRange(-30, 30);
    flakes[i + 1] = random.nextFloat01();
    flakes[i + 2] = random.nextRange(-10, 49);
  }
  const snow = lights(parent, flakes, "snow");
  const source = new RenderTarget({
    width: 1,
    height: 1,
    depth: true,
    samples: 4,
  });
  const horizontal = new RenderTarget({ width: 1, height: 1 }),
    vertical = new RenderTarget({ width: 1, height: 1 });
  const passes = createBloomPasses({
    source,
    horizontal,
    vertical,
    threshold: 0.68,
    radius: 3.85,
    strength: 0.52,
  });
  const path = new CatmullRomTrajectory({
    points: [
      v(0, 12.3, 41),
      v(-10, 11, 32),
      v(-8, 3.5, 21),
      v(3, 2.7, 17),
      v(12, 9, 13),
      v(14, 18, 6),
      v(7.5, 26, 5),
      v(0, 30, 6),
      v(-7, 29, 9),
      v(-10, 20, 21),
      v(-7, 14, 34),
    ],
    duration: 44,
    closed: true,
  });
  const aim = v(0, 0, 0);
  let view: View = "plaza",
    time = 0,
    departure = 0;
  let paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let yaw = 0,
    pitch = 0,
    zoom = 1;
  let lit = true;
  function position() {
    const narrow = view === "garden" ? 1 : Math.min(1, camera.aspect / 0.64);
    let fov = 0.971;
    if (view === "tour") {
      path.samplePosition((time - departure) % 44, camera.position);
      const y = camera.position.y;
      aim.set(
        0,
        Math.min(28.8, Math.max(5, y * 0.85 + 3.6)),
        Math.min(6, Math.max(0, 10 - y)),
      );
      fov = 1.04;
    } else if (view === "star") {
      camera.position.set(-3.5, 28.5, 6.9);
      aim.set(0, 28.4, 0);
      fov = 0.75;
    } else if (view === "garden") {
      camera.position.set(
        0,
        7.4,
        41 + Math.min(21, Math.max(13, 8.68 / camera.aspect)),
      );
      aim.set(0, 14.6, 0);
      fov = Math.max(0.83, 2 * Math.atan(0.571 / camera.aspect));
    } else if (view === "rink") {
      camera.position.set(0, 1.72, 26.4);
      aim.set(0, 6.8, 1.3);
      fov = 1.06;
    } else {
      camera.position.set(0, 12.3, 41);
      aim.set(0, 11.4, 0);
    }
    const dx = camera.position.x - aim.x,
      dz = camera.position.z - aim.z;
    camera.position.x = aim.x + dx * Math.cos(yaw) + dz * Math.sin(yaw);
    camera.position.z = aim.z + dz * Math.cos(yaw) - dx * Math.sin(yaw);
    aim.y += pitch * Math.hypot(dx, dz);
    camera.fieldOfView = Math.min(1.48, (fov * zoom) / narrow);
    camera.updateProjectionMatrix();
    camera.lookAt(aim);
  }
  function draw() {
    position();
    tree.update(time, lit);
    flags(time);
    angels.update(time);
    skate(time);
    flow(time);
    snow.update(time);
    resolveWorldTransforms(scene);
    if (view !== "star" && view !== "garden") ice.render(camera);
    renderer.render(scene, viewport, undefined, source);
    for (const pass of passes) renderer.renderEffect(pass);
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    renderer.resize(w, h, Math.min(devicePixelRatio, 2, 1920 / Math.max(w, h)));
    source.resize(canvas.width, canvas.height);
    ice.resize(canvas.width, canvas.height);
    horizontal.resize(
      Math.ceil(canvas.width / 2),
      Math.ceil(canvas.height / 2),
    );
    vertical.resize(horizontal.width, horizontal.height);
    draw();
  }
  let frame = 0,
    last = performance.now();
  function tick(now: number) {
    time += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    draw();
    frame = requestAnimationFrame(tick);
  }
  function play() {
    cancelAnimationFrame(frame);
    const control = button("play");
    control.title = paused ? "Play" : "Pause";
    control.setAttribute("aria-label", control.title);
    document
      .querySelector("#symbol")!
      .setAttribute(
        "d",
        paused ? "M6 3L21 12L6 21Z" : "M6 4H10V20H6ZM14 4H18V20H14Z",
      );
    last = performance.now();
    if (!paused) frame = requestAnimationFrame(tick);
  }
  for (const id of views)
    button(id).onclick = () => {
      view = id;
      for (const option of views)
        button(option).setAttribute("aria-pressed", String(id === option));
      yaw = 0;
      pitch = 0;
      zoom = 1;
      departure = time;
      if (view === "tour") {
        paused = false;
        play();
      }
      draw();
    };
  button("lights").onclick = () => {
    lit = !lit;
    button("lights").setAttribute("aria-pressed", String(lit));
    draw();
  };
  button("snow").onclick = () => {
    snow.layer.visible = !snow.layer.visible;
    button("snow").setAttribute("aria-pressed", String(snow.layer.visible));
    draw();
  };
  button("play").onclick = () => {
    paused = !paused;
    play();
  };
  canvas.onkeydown = (e) => {
    if (e.code === "Space") {
      e.preventDefault();
      if (!e.repeat) button("play").click();
    }
  };
  let x = 0,
    y = 0;
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    x = e.clientX;
    y = e.clientY;
  };
  canvas.onpointermove = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    const limit =
      view === "garden"
        ? 0.053
        : view === "plaza"
          ? 0.43
          : view === "tour"
            ? 0.12
            : view === "rink"
              ? 0.7
              : 1.64;
    yaw = Math.max(-limit, Math.min(limit, yaw + (x - e.clientX) * 0.005));
    pitch = Math.max(-0.39, Math.min(0.64, pitch + (e.clientY - y) * 0.002));
    x = e.clientX;
    y = e.clientY;
    draw();
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom = Math.max(0.39, Math.min(1.4, zoom * Math.exp(0.001 * e.deltaY)));
    draw();
  };
  const observer = new ResizeObserver(resize);
  resize();
  observer.observe(canvas);
  play();
  status.hidden = true;
  document.body.dataset.ready = "true";
  window.addEventListener("pagehide", (e) => {
    if (e.persisted) return;
    observer.disconnect();
    cancelAnimationFrame(frame);
    const resources = new Set<{ dispose(): void }>([
      source,
      horizontal,
      vertical,
      tree.needles,
      ice,
    ]);
    scene.traverse((node) => {
      if (node instanceof Renderable && node.material instanceof Material) {
        resources.add(node.geometry);
        resources.add(node.material);
        if ("map" in node.material && node.material.map instanceof Texture)
          resources.add(node.material.map);
      }
    });
    for (const resource of resources) resource.dispose();
    renderer.dispose();
  });
}
start().catch((error: unknown) => {
  console.error(error);
  status.textContent =
    "The plaza could not open. Check that WebGL 2 is enabled and reload.";
});
