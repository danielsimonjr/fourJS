import { animate, Timeline } from "fourJS/animation";
import { Application } from "fourJS/application";
import { AssetManager, textLoader } from "fourJS/assets";
import { createFrameStats, recordRenderStatistics } from "fourJS/diagnostics";
import { KeyboardInput, createPickRay } from "fourJS/input";
import { Vector3 } from "fourJS/math";
import { CatmullRomTrajectory, FollowRig } from "fourJS/motion";
import {
  createBloomPasses,
  createRenderStatistics,
  resetRenderStatistics,
  RenderTarget,
} from "fourJS/render";
import {
  registerNodeMaterialPipeline,
  registerParticlePipeline,
  WebglRenderer,
} from "fourJS/render-webgl";
import {
  DirectionalLight,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransform,
  resolveWorldTransforms,
} from "fourJS/scene";
import {
  createDefaultComponentSerializers,
  decodeSceneDocument,
  instantiateScene,
} from "fourJS/serialization";
import { buildBooms } from "./booms.js";
import { buildFleet } from "./fleet.js";
import { flightMap } from "../flight-map.js";
import { buildStation } from "./station.js";
import { buildSpace } from "./space.js";
import { driveAudio, rig } from "./systems.js";

const element = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.querySelector<T>("#" + id)!;
const canvas = element<HTMLCanvasElement>("space");
const params = new URLSearchParams(location.search);
const wantGPU = params.get("gpu") === "1";
const useRapier = params.get("solver") === "rapier";
const duration = 18;

async function graphics() {
  if (wantGPU) {
    const { WebgpuRenderer, registerWebgpuNodeMaterialPipeline } =
      await import("fourJS/render-webgpu");
    registerWebgpuNodeMaterialPipeline();
    const gpu = new WebgpuRenderer();
    await gpu.initialize({ canvas });
    return gpu;
  }
  registerNodeMaterialPipeline();
  registerParticlePipeline();
  const gl = new WebglRenderer();
  await gl.initialize({ canvas, antialias: true });
  return gl;
}

async function start() {
  const assets = new AssetManager();
  const app = new Application({ renderer: false, assets });
  const [renderer, chart, route] = await Promise.all([
    graphics(),
    flightMap(element<HTMLCanvasElement>("radar"), "periapsis"),
    assets.load(
      new URL("./transfer.four.json", import.meta.url).href,
      textLoader,
    ),
  ]);
  const path = instantiateScene(
    decodeSceneDocument(route),
    createDefaultComponentSerializers(),
  );
  const course = new CatmullRomTrajectory({
    points: path.children.map((p) => p.position),
    closed: true,
    duration,
  });
  const camera = new PerspectiveCamera({
    fieldOfView: 0.84,
    near: 0.04,
    far: 150,
  });
  const view = createFullscreenViewport(camera);
  view.clearColor = [0.01, 0.02, 0.045, 1];
  const views = [view];
  const target = new Vector3();
  const center = new Vector3();
  const direction = new Vector3();
  chart.trace(course, duration);
  const sun = new DirectionalLight({ color: [1, 0.91, 0.8], intensity: 1.08 });
  sun.position.set(-6, 4, 3);
  sun.lookAt(target);
  app.scene.add(camera, sun);
  Object.assign(app.scene.ambientLight, [0.235, 0.29, 0.38]);
  const updateSky = buildSpace(app.scene);
  const station = buildStation(app.scene);
  const fleet = await buildFleet(app.scene, useRapier);
  chart.track(fleet.craft);
  const booms = await buildBooms(app.scene);
  const sails = rig(app);
  await app.initialize();
  app.start();
  const surface = new RenderTarget({ width: 1, height: 1, depth: true });
  const across = new RenderTarget({ width: 1, height: 1 });
  const down = new RenderTarget({ width: 1, height: 1 });
  const effects = createBloomPasses({
    source: surface,
    horizontal: across,
    vertical: down,
    threshold: 0.67,
    radius: 2.5,
    strength: 0.68,
  });
  const stats = createFrameStats(),
    counts = createRenderStatistics();
  renderer.statistics = counts;
  const play = element("play"),
    panel = element("panel"),
    clock = element("clock");
  const power = element<HTMLInputElement>("power"),
    bloom = element<HTMLInputElement>("bloom");
  const button = element<HTMLAnchorElement>("switch");
  const choices = new URLSearchParams(params);
  if (wantGPU) {
    choices.delete("gpu");
    button.textContent = "Use WebGL 2";
  } else choices.set("gpu", "1");
  button.href = "?" + choices.toString();
  const solver = element<HTMLAnchorElement>("solver");
  const alternate = new URLSearchParams(params);
  if (useRapier) alternate.delete("solver");
  else alternate.set("solver", "rapier");
  solver.href = "?" + alternate.toString();
  solver.textContent = useRapier ? "Use PhysJS" : "Try Rapier";
  element("backend").textContent = wantGPU ? "WebGPU" : "WebGL 2";
  element("ships").textContent = String(fleet.count);
  let seconds = 0,
    paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let last = 0,
    frame = 0,
    flightStart = 0,
    yaw = 0.35,
    pitch = 0.19,
    zoom = 1;
  let mode: "orbit" | "survey" | "flight" | "follow" = "orbit";
  const chase = new FollowRig({ frame: "target" });
  let followed = fleet.craft[0];
  const ship = element<HTMLSelectElement>("ship");
  for (let i = 0; i < fleet.count; i++)
    ship.add(new Option("Freighter 0" + String(i + 1), String(i)));
  let audio: ReturnType<typeof driveAudio> | undefined;
  const burst = { value: 0 };
  const flash = new Timeline().at(
    0,
    animate(burst).to({ value: 1 }, 0.22).ease("cubic-out").yoyo().repeat(1),
  );
  flash.play();
  let fired = -10;
  const track = element<HTMLInputElement>("track");
  track.oninput = () => {
    paused = true;
    playback();
    flightStart = seconds - track.valueAsNumber;
    draw();
  };
  function drive() {
    return Math.min(1, power.valueAsNumber / 100 + burst.value * 0.55);
  }
  app.on("fixedUpdate", ({ fixedDeltaTime }) => {
    fleet.step(fixedDeltaTime, drive());
    booms.step(fixedDeltaTime);
  });

  function aim() {
    const aspect = Math.min(1, camera.aspect);
    const travel = (seconds - flightStart) % duration;
    let warp = burst.value;
    if (mode === "follow") {
      const distance = (1.55 * zoom) / Math.max(0.55, aspect);
      chase.offset.set(
        Math.sin(yaw) * Math.cos(pitch) * distance,
        Math.sin(pitch) * distance,
        Math.cos(yaw) * Math.cos(pitch) * distance,
      );
      chase.apply(camera, 0);
      target.setFromMatrixPosition(resolveWorldTransform(followed));
      // Keep the camera clear of the gate while the ship passes through or around it.
      const eye = camera.position;
      const clearance = Math.max(
        0,
        Math.min(1, (1.65 - Math.abs(eye.z)) / 0.85),
      );
      if (clearance > 0) {
        const radius = Math.hypot(eye.x, eye.y);
        const innerLane = Math.abs(target.x) < 2.48;
        const limit = innerLane
          ? Math.min(1.45, radius)
          : Math.max(3.45, radius);
        if (radius > 0) {
          const scale = 1 + clearance * (limit / radius - 1);
          eye.set(eye.x * scale, eye.y * scale, eye.z);
        }
      }
    } else if (mode === "flight") {
      if (!paused) track.valueAsNumber = travel;
      course.samplePosition(travel, camera.position);
      // Look through the aperture before gradually turning back towards the departing ring.
      const turn = Math.PI * Math.max(0, Math.min(1, (travel - 7) / 3.4));
      target
        .copy(camera.position)
        .add(direction.set(-Math.sin(turn), 0, -Math.cos(turn)));
      if (travel < 4) target.lerp(center, 1 - travel / 4);
      if (travel > 10.4) target.lerp(center, Math.min(1, (travel - 10.4) / 2));
      warp = Math.max(warp, Math.exp(-((travel - 5.25) ** 2) / 2));
    } else {
      const angle = yaw + Math.sin(seconds * 0.093) * 0.18;
      const radius =
        ((mode === "survey" ? 14 : 8.8) * zoom) / Math.max(0.43, aspect);
      camera.position.set(
        Math.sin(angle) * Math.cos(pitch) * radius,
        Math.sin(pitch) * radius,
        Math.cos(angle) * Math.cos(pitch) * radius,
      );
      target.set(-0.48 * Math.max(0, Math.min(1, camera.aspect - 1)), 0, 0);
    }
    camera.fieldOfView = 0.84 + warp * 0.27;
    camera.updateProjectionMatrix();
    camera.lookAt(target);
    return warp;
  }
  function draw(dt = 0) {
    seconds += dt;
    if (seconds - fired < 0.45) flash.seek(seconds - fired);
    else burst.value = 0;
    station(seconds, drive());
    sails.drive(seconds, drive());
    app.step(dt);
    const warp = aim();
    updateSky(seconds, warp);
    resolveWorldTransforms(app.scene);
    audio?.update();
    resetRenderStatistics(counts);
    renderer.render(
      app.scene,
      views,
      undefined,
      bloom.checked ? surface : null,
    );
    if (bloom.checked) for (const pass of effects) renderer.renderEffect(pass);
    recordRenderStatistics(stats, counts);
    if (
      paused ||
      dt === 0 ||
      Math.floor(seconds * 10) !== Math.floor((seconds - dt) * 10)
    ) {
      chart.draw(camera);
      clock.textContent =
        String(Math.floor(seconds / 60)).padStart(2, "0") +
        ":" +
        ((Math.floor(seconds * 10) % 600) / 10).toFixed(1).padStart(4, "0");
      element("draws").textContent = String(stats.drawCalls);
      element("triangles").textContent =
        stats.triangles.toLocaleString("en-US");
      element("speed").textContent = fleet.speed.toFixed(2) + " m/s";
    }
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio, 1.75, 1920 / Math.max(w, h));
    renderer.resize(w, h, ratio);
    camera.aspect = w / h;
    surface.resize(canvas.width, canvas.height);
    across.resize(Math.ceil(canvas.width / 2), Math.ceil(canvas.height / 2));
    down.resize(across.width, across.height);
    draw();
  }
  function tick(now: number) {
    const dt = Math.min(1 / 15, Math.max(0, now - last) / 1000);
    last = now;
    draw(dt);
    frame = requestAnimationFrame(tick);
  }
  function playback() {
    play.textContent = paused ? "Play" : "Pause";
    cancelAnimationFrame(frame);
    last = performance.now();
    if (!paused) frame = requestAnimationFrame(tick);
  }
  function select(next: typeof mode) {
    mode = next;
    if (next !== "follow") ship.value = "";
    chase.target = next === "follow" ? followed : null;
    element("scrub").hidden = mode !== "flight";
    track.valueAsNumber = 0;
    for (const key of ["orbit", "survey", "flight"])
      element(key).setAttribute("aria-pressed", String(next === key));
    element("mode").textContent =
      next === "follow"
        ? ship.selectedOptions[0].text
        : next === "flight"
          ? "Transit · 18 s loop"
          : next === "survey"
            ? "Polar survey"
            : "Station orbit";
    element("hint").textContent =
      next === "flight"
        ? "Select Orbit to leave the flight path"
        : next === "follow"
          ? "Drag to look around · Orbit to leave"
          : "Drag to orbit · Scroll to zoom · Select a ship to follow";
    pitch = next === "survey" ? 1.07 : next === "follow" ? 0.27 : 0.19;
    yaw = next === "survey" ? -0.79 : next === "follow" ? Math.PI - 0.24 : 0.35;
    zoom = 1;
    flightStart = seconds;
    if (next === "flight") {
      paused = false;
      playback();
    }
    draw();
  }
  function follow(index: number) {
    followed = fleet.craft[index];
    ship.value = String(index);
    panel.hidden = true;
    element("toggle").setAttribute("aria-expanded", "false");
    canvas.focus();
    select("follow");
  }
  ship.onchange = () => {
    if (ship.value === "") select("orbit");
    else follow(Number(ship.value));
  };
  element("flight").onclick = () => select("flight");
  element("orbit").onclick = () => select("orbit");
  element("survey").onclick = () => select("survey");
  play.onclick = () => {
    paused = !paused;
    playback();
  };
  element("pulse").onclick = () => {
    fired = seconds;
    fleet.pulse();
    booms.pulse();
    audio?.pulse();
    if (paused) {
      draw(1 / 15);
    } else draw();
  };
  element("audio").onclick = () => {
    if (audio) {
      audio.dispose();
      audio = undefined;
    } else {
      audio = driveAudio(camera, app.scene);
      audio.pulse();
    }
    element("audio").setAttribute("aria-pressed", String(!!audio));
  };
  element("toggle").onclick = () => {
    panel.hidden = !panel.hidden;
    element("toggle").setAttribute("aria-expanded", String(!panel.hidden));
  };
  element("save").onclick = () => chart.exportSvg();
  power.oninput = () => {
    element("level").textContent = power.value + "%";
    draw();
  };
  bloom.onchange = () => draw();
  element("reset").onclick = () => {
    seconds = 0;
    fired = -10;
    fleet.reset();
    booms.reset();
    sails.reset();
    power.value = "65";
    element("level").textContent = "65%";
    bloom.checked = true;
    select("orbit");
  };
  let downX = 0,
    downY = 0,
    dragging = false;
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    downX = e.clientX;
    downY = e.clientY;
    dragging = false;
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointerup = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId) || dragging || mode === "flight")
      return;
    const bounds = canvas.getBoundingClientRect();
    const origin = new Vector3();
    createPickRay(
      camera,
      (2 * (e.clientX - bounds.left)) / bounds.width - 1,
      1 - (2 * (e.clientY - bounds.top)) / bounds.height,
      origin,
      direction,
    );
    const index = fleet.pick(origin, direction);
    if (index >= 0) follow(index);
  };
  canvas.onpointermove = (e) => {
    if (mode === "flight" || !canvas.hasPointerCapture(e.pointerId)) return;
    if (!dragging && Math.hypot(e.clientX - downX, e.clientY - downY) < 4)
      return;
    dragging = true;
    yaw -= e.movementX * 0.008;
    pitch = Math.min(1.52, Math.max(-1.52, pitch + e.movementY * 0.008));
    draw();
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    if (mode === "flight") return;
    zoom = Math.max(0.5, Math.min(1.85, zoom * Math.exp(e.deltaY * 0.001)));
    draw();
  };
  const keys = new KeyboardInput(canvas, { focusTarget: () => camera });
  camera.on("keydown", (e) => {
    if (e.repeat) return;
    if (e.code === "Space") {
      e.preventDefault();
      play.click();
    }
    if (/^Digit[1-4]$/.test(e.code)) follow(Number(e.code.slice(-1)) - 1);
    if (e.code === "KeyP") element("pulse").click();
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
    chart.dispose();
    fleet.dispose();
    booms.dispose();
    app.dispose();
    assets.dispose();
    for (const resource of [surface, across, down, renderer])
      resource.dispose();
  });
}
void start().catch((error: unknown) => {
  console.error(error);
  element("loading").textContent = String(error);
  if (wantGPU) {
    const link = document.createElement("a");
    link.href = "./";
    link.textContent = "Use WebGL 2";
    element("loading").append(link);
  }
});
