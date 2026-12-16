import { Vector3 } from "fourJS/math";
import {
  Scene,
  PerspectiveCamera,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "fourJS/scene";
import {
  WebglRenderer,
  registerGlShadowAtlas,
  registerShadowPipeline,
  registerNodeMaterialPipeline,
} from "fourJS/render-webgl";
import { RenderTarget, createBloomPasses } from "fourJS/render";
import { buildCoaster } from "./coaster.js";
import { buildMidway } from "./midway.js";
import { buildBay } from "./bay.js";
import { boardwalk } from "./boardwalk.js";

const byId = (name: string) => document.getElementById(name)!;
const canvas = document.querySelector("canvas")!;
const modes = ["park", "coaster", "wheel"] as const;
type Mode = (typeof modes)[number];

async function start() {
  registerNodeMaterialPipeline();
  registerShadowPipeline();
  registerGlShadowAtlas();
  const renderer = new WebglRenderer();
  await renderer.initialize({ canvas, antialias: true });
  const scene = new Scene();
  const camera = new PerspectiveCamera({
    near: 0.07,
    far: 650,
    fieldOfView: 0.86,
  });
  const views = [createFullscreenViewport(camera)];
  const look = new Vector3(),
    up = new Vector3(0, 1, 0);
  const key = new DirectionalLight({
    color: [1, 0.77, 0.53],
    intensity: 1.14,
    castShadow: true,
    shadow: { mapSize: 2048, extent: 47, far: 175, bias: 0.0005 },
  });
  key.position.set(-52, 42, 32);
  key.lookAt(look);
  const fill = new DirectionalLight({
    color: [0.53, 0.69, 1],
    intensity: 0.57,
  });
  fill.position.set(15, 12, -15);
  fill.lookAt(look);
  scene.add(camera, key, fill);
  const coaster = buildCoaster(scene);
  const wheel = buildMidway(scene);
  boardwalk(scene);
  const bay = buildBay(scene);
  const source = new RenderTarget({
    width: 1,
    height: 1,
    depth: true,
    samples: 4,
  });
  const horizontal = new RenderTarget({ width: 1, height: 1 });
  const vertical = new RenderTarget({ width: 1, height: 1 });
  const glow = createBloomPasses({
    source,
    horizontal,
    vertical,
    threshold: 0.68,
    strength: 0.56,
    radius: 2.2,
  });
  const play = byId("play"),
    icon = byId("icon"),
    time = byId("time"),
    speed = byId("speed");
  const seek = byId("seek") as HTMLInputElement;

  let mode: Mode = "park",
    seconds = 0,
    night = false;
  let paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let yaw = 0.095,
    pitch = 0.24,
    zoom = 1;
  let last = 0,
    frame = 0;
  function lighting() {
    bay.night(night);
    key.intensity = night ? 0.36 : 1.14;
    fill.intensity = night ? 0.43 : 0.57;
    Object.assign(
      scene.ambientLight,
      night ? [0.15, 0.19, 0.34] : [0.41, 0.38, 0.5],
    );
    byId("night").setAttribute("aria-pressed", String(night));
    byId("night").querySelector("span")!.textContent = night
      ? "Sunset"
      : "Night";
  }
  function duration() {
    return mode === "wheel" ? wheel.duration : coaster.duration;
  }
  function draw() {
    coaster.update(seconds);
    wheel.update(seconds);
    bay.update(seconds);
    if (mode === "park") {
      const a = yaw + 0.09 * Math.sin(seconds * 0.13);
      const distance = Math.min(295, zoom * Math.max(72, 105 / camera.aspect));
      // Keep a distant portrait camera above the nearest skyline.
      const elevation = distance > 126 ? Math.max(pitch, 0.18) : pitch;
      camera.position.set(
        Math.sin(a) * distance * Math.cos(elevation),
        6 + distance * Math.sin(elevation),
        Math.cos(a) * distance * Math.cos(elevation),
      );
      look.set(0, 6, 0);
      up.set(0, 1, 0);
    } else {
      const ride = mode === "coaster" ? coaster : wheel;
      ride.ride(seconds, camera.position, look, up);
    }
    camera.fieldOfView = mode === "park" ? 0.86 : 1.19;
    camera.updateProjectionMatrix();
    camera.lookAt(look, up);
    resolveWorldTransforms(scene);
    bay.water.capture(renderer, scene, camera, seconds);
    renderer.render(scene, views, undefined, source);
    for (const effect of glow) renderer.renderEffect(effect);
    const cycle = seconds % duration();
    seek.valueAsNumber = (cycle / duration()) * 100;
    time.textContent = cycle.toFixed(1) + " s";
    speed.textContent =
      mode === "wheel"
        ? camera.position.y.toFixed(1) + " m above deck"
        : (mode === "park" ? "Train · " : "") +
          Math.round(coaster.speed(seconds) * 3.6) +
          " km/h";
  }
  function resize() {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.resize(
      width,
      height,
      Math.min(devicePixelRatio, 2, 1920 / Math.max(width, height)),
    );
    camera.aspect = width / height;
    source.resize(canvas.width, canvas.height);
    horizontal.resize(
      Math.ceil(canvas.width / 2),
      Math.ceil(canvas.height / 2),
    );
    vertical.resize(horizontal.width, horizontal.height);
    draw();
  }
  function tick(now: number) {
    seconds += Math.min(0.08, Math.max(0, now - last) / 1000);
    last = now;
    draw();
    frame = requestAnimationFrame(tick);
  }
  function playback() {
    cancelAnimationFrame(frame);
    play.setAttribute("aria-label", paused ? "Play" : "Pause");
    play.title = paused ? "Play" : "Pause";
    icon.setAttribute(
      "d",
      paused ? "M4 1L15 8L4 15Z" : "M3 2h4v12H3zm6 0h4v12H9z",
    );
    last = performance.now();
    if (!paused) frame = requestAnimationFrame(tick);
  }
  function select(next: Mode) {
    mode = next;
    for (const id of modes)
      byId(id).setAttribute("aria-pressed", String(id === mode));
    byId("caption").textContent =
      mode === "park"
        ? "Drag to orbit · Scroll to zoom"
        : mode === "wheel"
          ? "Gondola 01"
          : "Front seat";
    canvas.style.cursor = mode === "park" ? "grab" : "default";
    draw();
  }
  for (const id of modes) byId(id).onclick = () => select(id);
  play.onclick = () => {
    paused = !paused;
    playback();
  };
  byId("night").onclick = () => {
    night = !night;
    lighting();
    draw();
  };
  byId("reset").onclick = () => {
    seconds = 0;
    night = false;
    yaw = 0.095;
    pitch = 0.24;
    zoom = 1;
    lighting();
    select("park");
    playback();
  };
  seek.oninput = () => {
    paused = true;
    playback();
    seconds =
      (Math.floor(seconds / duration()) +
        Math.min(0.9999, seek.valueAsNumber / 100)) *
      duration();
    draw();
  };
  canvas.onkeydown = (event) => {
    if (event.code === "Space") {
      event.preventDefault();
      if (!event.repeat) play.click();
    }
  };
  canvas.onpointerdown = (e) => {
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (mode !== "park" || !canvas.hasPointerCapture(e.pointerId)) return;
    yaw -= e.movementX * 0.006;
    pitch = Math.min(1.44, Math.max(0.048, pitch + e.movementY * 0.006));
    draw();
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    if (mode !== "park") return;
    zoom = Math.min(1.35, Math.max(0.65, zoom * Math.exp(0.001 * e.deltaY)));
    draw();
  };
  const observer = new ResizeObserver(resize);
  lighting();
  resize();
  observer.observe(canvas);
  document.body.dataset["ready"] = "true";
  playback();
  window.addEventListener("pagehide", (e) => {
    if (e.persisted) return;
    cancelAnimationFrame(frame);
    observer.disconnect();
    bay.dispose();
    source.dispose();
    horizontal.dispose();
    vertical.dispose();
    renderer.dispose();
  });
}
void start().catch((error: unknown) => {
  console.error(error);
  byId("loading").textContent = String(error);
});
