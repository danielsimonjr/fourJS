import { animate, Timeline } from "fourJS/animation";
import { Application } from "fourJS/application";
import { AssetManager, textLoader } from "fourJS/assets";
import { createFrameStats, recordRenderStatistics } from "fourJS/diagnostics";
import { KeyboardInput, createPickRay } from "fourJS/input";
import { Vector3 } from "fourJS/math";
import { CatmullRomTrajectory, FollowRig } from "fourJS/motion";
import {
  RenderTarget,
  createBloomPasses,
  createRenderStatistics,
  resetRenderStatistics,
} from "fourJS/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
  registerParticlePipeline,
} from "fourJS/render-webgl";
import {
  Group,
  DirectionalLight,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "fourJS/scene";
import {
  createDefaultComponentSerializers,
  decodeSceneDocument,
  instantiateScene,
} from "fourJS/serialization";
import { flightMap } from "../flight-map.js";
import { buildCorona } from "./corona.js";
import { buildCitadel } from "./citadel.js";
import { buildFlock } from "./flock.js";
import { buildPendants } from "./pendants.js";
import { flags, windSound } from "./festival.js";
import { buildSky } from "./sky.js";
import { buildWhale } from "./whale.js";

const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.querySelector<T>("#" + id)!;
const canvas = el<HTMLCanvasElement>("sky");
const params = new URLSearchParams(location.search);
const gpu = params.get("gpu") === "1",
  rapier = params.get("solver") === "rapier";
const duration = 36;
const views = ["orbit", "city", "glide", "ray"] as const;
type View = (typeof views)[number];

async function rendererForCanvas() {
  if (gpu) {
    const { WebgpuRenderer, registerWebgpuNodeMaterialPipeline } =
      await import("fourJS/render-webgpu");
    registerWebgpuNodeMaterialPipeline();
    const renderer = new WebgpuRenderer();
    await renderer.initialize({ canvas });
    return renderer;
  }
  registerNodeMaterialPipeline();
  registerParticlePipeline();
  const renderer = new WebglRenderer();
  await renderer.initialize({ canvas, antialias: true });
  return renderer;
}

async function start() {
  const assets = new AssetManager();
  const app = new Application({
    renderer: false,
    assets,
    fixedTimeStep: 1 / 60,
  });
  const scene = app.scene;
  const body = new Group();
  scene.add(body);
  const [renderer, map, route, flock, lamps] = await Promise.all([
    rendererForCanvas(),
    flightMap(el<HTMLCanvasElement>("map"), "skyreef"),
    assets.load(
      new URL("./voyage.four.json", import.meta.url).href,
      textLoader,
    ),
    buildFlock(scene, rapier),
    buildPendants(body),
  ]);
  const waypoints = instantiateScene(
    decodeSceneDocument(route),
    createDefaultComponentSerializers(),
  );
  const course = new CatmullRomTrajectory({
    points: waypoints.children.map((p) => p.position),
    closed: true,
    duration,
  });
  map.trace(course, duration);
  map.track(flock.rays);
  const sky = buildSky(scene);
  const whale = buildWhale(body);
  const city = buildCitadel(body);
  const corona = buildCorona(body);
  const cloth = flags(app, body);
  const camera = new PerspectiveCamera({
    near: 0.05,
    far: 620,
    fieldOfView: 0.85,
  });
  const viewport = [createFullscreenViewport(camera)];
  const look = new Vector3();
  const sun = new DirectionalLight({
    color: [1, 0.835, 0.71],
    intensity: 1.04,
  });
  sun.position.set(-25, 20, 20);
  sun.lookAt(look);
  const bounce = new DirectionalLight({
    color: [0.41, 0.78, 1],
    intensity: 0.82,
  });
  bounce.position.set(10, 6, -17);
  bounce.lookAt(look);
  Object.assign(scene.ambientLight, [0.4, 0.43, 0.63]);
  scene.add(camera, sun, bounce);
  await app.initialize();
  app.start();
  const source = new RenderTarget({
    width: 1,
    height: 1,
    depth: true,
    samples: gpu ? 1 : 4,
  });
  const horizontal = new RenderTarget({ width: 1, height: 1 }),
    vertical = new RenderTarget({ width: 1, height: 1 });
  const passes = createBloomPasses({
    source,
    horizontal,
    vertical,
    threshold: 0.74,
    radius: 2.6,
    strength: 0.52,
  });
  const counts = createRenderStatistics(),
    stats = createFrameStats();
  renderer.statistics = counts;
  const play = el("play"),
    panel = el("chart"),
    sound = el("sound"),
    aurora = el("aurora");
  const seek = el<HTMLInputElement>("seek"),
    bloom = el<HTMLInputElement>("bloom");
  function alternate(
    id: string,
    key: string,
    value: string,
    active: boolean,
    title: string,
  ) {
    const other = new URLSearchParams(params);
    if (active) other.delete(key);
    else other.set(key, value);
    const a = el<HTMLAnchorElement>(id);
    a.href = "?" + other.toString();
    if (active) a.textContent = title;
  }
  alternate("backend", "gpu", "1", gpu, "Use WebGL 2");
  alternate("solver", "solver", "rapier", rapier, "Use PhysJS");
  let audio: ReturnType<typeof windSound> | undefined;
  let mode: View = "orbit",
    seconds = 0,
    travel = 0,
    frame = 0,
    last = 0,
    sim = 0;
  let paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let yaw = -0.388,
    pitch = 0.106,
    zoom = 1,
    selected = 0;
  const chase = new FollowRig({ frame: "target" });
  const storm = { value: 0 };
  const weather = new Timeline().at(
    0,
    animate(storm).to({ value: 1 }, 3).ease("cubic-in-out"),
  );
  weather.play();
  let active = false,
    transition = 0;
  app.on("fixedUpdate", ({ fixedDeltaTime: dt }) => {
    sim += dt;
    flock.step(dt, sim, storm.value);
    lamps.step(dt, sim, storm.value);
  });
  const offset = new Vector3();
  function aim() {
    const aspect = camera.aspect;
    if (mode === "glide") {
      course.samplePosition(travel, camera.position);
      const { x, y } = camera.position;
      look.set(
        Math.min(4, Math.max(-10, x * 0.53 - 2)),
        Math.max(-1, Math.min(y * 0.74, 6.6)),
        0,
      );
      seek.valueAsNumber = travel;
      el("elapsed").textContent = travel.toFixed(1) + " s";
    } else {
      const drift = mode === "orbit" ? 0.13 * Math.sin(seconds * 0.16) : 0;
      offset.set(
        Math.sin(yaw + drift) * Math.cos(pitch),
        Math.sin(pitch),
        Math.cos(yaw + drift) * Math.cos(pitch),
      );
      if (mode === "ray") {
        chase.offset.copy(offset).scale((5 * zoom) / Math.min(1, aspect));
        chase.apply(camera, 0);
        look.copy(flock.rays[selected].position);
      } else {
        const wide = mode === "orbit";
        const distance = wide
          ? Math.min(168, Math.max(35, 51 / aspect) * zoom)
          : Math.max(12, 16 / aspect) * zoom;
        look.set(wide ? 1.3 : -3, body.position.y + (wide ? 1.9 : 6.2), 0);
        camera.position.copy(look).addScaledVector(offset, distance);
      }
    }
    camera.fieldOfView = mode === "glide" ? 1.13 : 0.85;
    camera.updateProjectionMatrix();
    camera.lookAt(look);
  }
  function draw(dt = 0) {
    seconds += dt;
    // A paused seek can land on the endpoint. Loop only as playback advances.
    if (mode === "glide" && dt > 0) travel = (travel + dt) % duration;
    transition = Math.max(0, Math.min(3, transition + (active ? dt : -dt)));
    weather.seek(transition);
    const charge = storm.value;
    body.position.y = 0.44 * Math.sin(seconds * 0.91) + charge * 0.94;
    cloth.setWind(seconds, charge);
    app.step(dt);
    flock.update(seconds, charge);
    whale.update(seconds, charge);
    city(seconds, charge);
    corona(seconds, charge);
    sky.update(seconds, charge);
    bounce.intensity = 0.82 + charge * 0.59;
    aim();
    resolveWorldTransforms(scene);
    audio?.update(charge, paused);
    resetRenderStatistics(counts);
    renderer.render(scene, viewport, undefined, bloom.checked ? source : null);
    if (bloom.checked) for (const pass of passes) renderer.renderEffect(pass);
    recordRenderStatistics(stats, counts);
    if (!panel.hidden) {
      map.draw(camera);
      el("stats").textContent =
        (gpu ? "WebGPU" : "WebGL 2") +
        " · " +
        (rapier ? "Rapier" : "PhysJS") +
        " · " +
        stats.drawCalls +
        " draws · " +
        stats.triangles.toLocaleString("en-US") +
        " triangles";
    }
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.resize(w, h, Math.min(devicePixelRatio, 2, 1920 / Math.max(w, h)));
    camera.aspect = w / h;
    source.resize(canvas.width, canvas.height);
    horizontal.resize(
      Math.ceil(canvas.width / 2),
      Math.ceil(canvas.height / 2),
    );
    vertical.resize(horizontal.width, horizontal.height);
    draw();
  }
  function tick(now: number) {
    const dt = Math.max(0, Math.min(1 / 15, (now - last) / 1000));
    last = now;
    draw(dt);
    frame = requestAnimationFrame(tick);
  }
  function playback() {
    cancelAnimationFrame(frame);
    play.title = paused ? "Play" : "Pause";
    play.setAttribute("aria-label", play.title);
    el("symbol").setAttribute(
      "d",
      paused ? "M6 3L21 12L6 21Z" : "M6 4h4v16H6zm8 0h4v16h-4z",
    );
    audio?.update(storm.value, paused);
    last = performance.now();
    if (!paused) frame = requestAnimationFrame(tick);
  }
  function chart(open: boolean) {
    panel.hidden = !open;
    el("tools").setAttribute("aria-expanded", String(open));
  }
  function show(next: View, index = 0) {
    chart(false);
    mode = next;
    selected = index;
    chase.target = next === "ray" ? flock.rays[selected] : null;
    el("ride").hidden = next !== "glide";
    pitch = next === "orbit" ? 0.106 : next === "city" ? 0.25 : 0.29;
    yaw = next === "orbit" ? -0.388 : next === "ray" ? 0.39 : -0.49;
    zoom = 1;
    travel = 0;
    for (const id of views)
      el(id).setAttribute("aria-pressed", String(id === mode));
    el("ray").textContent = next === "ray" ? "Manta " + (index + 1) : "Manta";
    draw();
  }
  for (const id of views)
    el(id).onclick = () =>
      show(
        id,
        id === "ray" && mode === "ray" ? (selected + 1) % flock.rays.length : 0,
      );
  play.onclick = () => {
    paused = !paused;
    playback();
  };
  seek.oninput = () => {
    paused = true;
    playback();
    travel = seek.valueAsNumber;
    draw();
  };
  aurora.onclick = () => {
    active = !active;
    aurora.setAttribute("aria-pressed", String(active));
    aurora.querySelector("span")!.textContent = active
      ? "Calm skies"
      : "Call aurora";
    if (paused) {
      transition = active ? 3 : 0;
      draw();
    }
  };
  el("tools").onclick = () => {
    chart(Boolean(panel.hidden));
    draw();
  };
  el("download").onclick = () => map.exportSvg();
  bloom.onchange = () => draw();
  sound.onclick = () => {
    if (audio) {
      audio.dispose();
      audio = undefined;
    } else {
      audio = windSound(camera, body);
      audio.update(storm.value, paused);
    }
    sound.setAttribute("aria-pressed", String(!!audio));
    el("speaker").setAttribute(
      "d",
      audio ? "M16 8q4 4 0 8m3-11q7 7 0 14" : "m16 9 6 6m-6 0 6-6",
    );
  };
  let x = 0,
    y = 0,
    moved = false;
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    chart(false);
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
    x = e.clientX;
    y = e.clientY;
    moved = false;
  };
  canvas.onpointermove = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    const dx = e.clientX - x,
      dy = e.clientY - y;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    moved = true;
    x = e.clientX;
    y = e.clientY;
    if (mode === "glide") return;
    yaw -= dx * 0.007;
    pitch = Math.max(-1.4, Math.min(1.4, pitch + dy * 0.007));
    draw();
  };
  canvas.onpointerup = (e) => {
    if (moved || !canvas.hasPointerCapture(e.pointerId)) return;
    const rect = canvas.getBoundingClientRect();
    const origin = new Vector3(),
      direction = new Vector3();
    createPickRay(
      camera,
      (2 * (e.clientX - rect.left)) / rect.width - 1,
      1 - (2 * (e.clientY - rect.top)) / rect.height,
      origin,
      direction,
    );
    const selectedRay = flock.pick(origin, direction);
    if (selectedRay >= 0) show("ray", selectedRay);
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    if (mode === "glide") return;
    zoom = Math.max(0.52, Math.min(1.6, zoom * Math.exp(e.deltaY * 0.001)));
    draw();
  };
  const keys = new KeyboardInput(canvas, { focusTarget: () => camera });
  camera.on("keydown", (e) => {
    if (e.repeat) return;
    if (e.code === "KeyA") aurora.click();
    if (e.code === "Space") {
      e.preventDefault();
      play.click();
    }
    if (/^Digit[1-7]$/.test(e.code)) show("ray", Number(e.code.slice(-1)) - 1);
  });
  const observer = new ResizeObserver(resize);
  resize();
  observer.observe(canvas);
  playback();
  document.body.dataset["ready"] = "true";
  window.addEventListener("pagehide", (e) => {
    if (e.persisted) return;
    cancelAnimationFrame(frame);
    observer.disconnect();
    keys.dispose();
    audio?.dispose();
    map.dispose();
    flock.dispose();
    lamps.dispose();
    cloth.dispose();
    sky.dispose();
    whale.dispose();
    app.dispose();
    assets.dispose();
    for (const resource of [source, horizontal, vertical, renderer])
      resource.dispose();
  });
}
void start().catch((error: unknown) => {
  console.error(error);
  el("loading").textContent = String(error);
  if (gpu || rapier) {
    const fallback = document.createElement("a");
    fallback.href = "./";
    fallback.textContent = "Use WebGL 2 and PhysJS";
    el("loading").append(fallback);
  }
});
