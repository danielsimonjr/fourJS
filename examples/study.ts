import { Application } from "fourJS/application";
import { Vector3 } from "fourJS/math";
import { WebglRenderer } from "fourJS/render-webgl";
import {
  DirectionalLight,
  PerspectiveCamera,
  createFullscreenViewport,
  type Scene,
} from "fourJS/scene";

/** Run a native fourJS scene with an orbit camera and a single adjustable parameter. */
export function show(
  title: string,
  description: string,
  control: string,
  create: (scene: Scene) => (seconds: number, value: number) => void,
) {
  const canvas = document.querySelector("canvas")!;
  const slider = document.querySelector("input")!;
  const play = document.querySelector<HTMLButtonElement>("#play")!;
  document.querySelector("h1")!.textContent = title;
  document.querySelector("p")!.textContent = description;
  document.querySelector("label span")!.textContent = control;
  const camera = new PerspectiveCamera({
    fieldOfView: Math.PI / 4,
    aspect: 1,
    near: 0.1,
    far: 100,
  });
  const view = createFullscreenViewport(camera);
  view.clearColor = [0.035, 0.059, 0.114, 1];
  const app = new Application({
    renderer: new WebglRenderer(),
    canvas,
    views: [view],
  });
  const origin = new Vector3();
  const sun = new DirectionalLight({ intensity: 0.88 });
  sun.position.set(4, 6, 5);
  sun.lookAt(origin);
  Object.assign(app.scene.ambientLight, [0.32, 0.34, 0.42]);
  app.scene.add(camera, sun);
  const update = create(app.scene);
  let seconds = 0,
    yaw = 0,
    pitch = 0.14,
    zoom = 1;
  let paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let last = 0,
    frame = 0;
  function draw() {
    const r = (7 * zoom) / Math.min(1, camera.aspect);
    camera.position.set(
      r * Math.sin(yaw) * Math.cos(pitch),
      r * Math.sin(pitch),
      r * Math.cos(yaw) * Math.cos(pitch),
    );
    camera.lookAt(origin);
    update(seconds, slider.valueAsNumber / 100);
    app.step(0);
  }
  function tick(now: number) {
    seconds += Math.min(0.1, Math.max(0, now - last) / 1000);
    last = now;
    draw();
    frame = requestAnimationFrame(tick);
  }
  function playback() {
    cancelAnimationFrame(frame);
    play.textContent = paused ? "Play" : "Pause";
    last = performance.now();
    if (!paused) frame = requestAnimationFrame(tick);
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (w && h) {
      app.resize(w, h, Math.min(2, devicePixelRatio));
      draw();
    }
  }
  async function start() {
    await app.initialize();
    app.start();
    resize();
    new ResizeObserver(resize).observe(canvas);
    slider.oninput = draw;
    play.onclick = () => {
      paused = !paused;
      playback();
    };
    document.querySelector<HTMLButtonElement>("#reset")!.onclick = () => {
      seconds = yaw = 0;
      pitch = 0.14;
      zoom = 1;
      slider.value = "50";
      draw();
    };
    canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId);
    canvas.onpointermove = (e) => {
      if (!canvas.hasPointerCapture(e.pointerId)) return;
      yaw -= e.movementX * 0.01;
      pitch = Math.max(-1.5, Math.min(1.5, pitch + e.movementY * 0.01));
      draw();
    };
    canvas.onwheel = (e) => {
      e.preventDefault();
      zoom = Math.min(2, Math.max(0.5, zoom * Math.exp(e.deltaY * 0.001)));
      draw();
    };
    playback();
  }
  void start().catch((error: unknown) => {
    document.querySelector("p")!.textContent = String(error);
    console.error(error);
  });
}
