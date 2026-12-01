import {
  workerCameraControls,
  compareWorkerControls,
} from "./offscreen-camera-controls.js";
import * as THREE from "three";
import { planeGeometry } from "@fourjs/geometry";
import {
  forwardCanvasInput,
  WorkerCanvasInput,
  PointerInput,
  KeyboardInput,
  type ScenePointerEvent,
  type SceneKeyEvent,
} from "@fourjs/input";
import { Vector3 } from "@fourjs/math";
import { UnlitMaterial } from "@fourjs/materials";
import { Renderable, RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

interface WorkerFrame {
  canvas?: OffscreenCanvas;
  inputPort?: MessagePort;
  controlPort?: MessagePort;
  mode?: "map" | "trackball";
  backend: "webgl" | "webgpu";
  size: number;
  green: boolean;
  completion?: Int32Array;
}

/** Draws two independently requested frames into a canvas transferred by the page. */
function installWorker() {
  let renderer: WebglRenderer | WebgpuRenderer;
  let output: OffscreenCanvasRenderingContext2D | null = null;
  const scene = new Scene();
  const material = new UnlitMaterial();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 4,
  });
  camera.position.z = 3;
  const mesh = new Renderable(planeGeometry({ width: 2, height: 2 }), material);
  scene.add(camera, mesh);
  resolveWorldTransforms(scene);
  let size = 0;
  async function draw() {
    const view = [createFullscreenViewport(camera)];
    if (output) {
      output.canvas.width = output.canvas.height = size;
      const target = new RenderTarget({
        width: size,
        height: size,
      });
      try {
        renderer.render(scene, view, undefined, target);
        const bytes = await renderer.readPixels(target);
        output.putImageData(
          new ImageData(new Uint8ClampedArray(bytes), size, size),
          0,
          0,
        );
      } finally {
        target.dispose();
      }
    } else renderer.render(scene, view);
  }

  function acceptInput(port: MessagePort) {
    const surface = new WorkerCanvasInput(port);
    const boxes = [
      {
        node: mesh,
        boundsMin: new Vector3(-0.75, -0.75, -0.01),
        boundsMax: new Vector3(0.75, 0.75, 0.01),
      },
    ];
    new PointerInput(surface, { camera, pickables: () => boxes });
    new KeyboardInput(surface, { focusTarget: () => mesh });
    mesh.on("click", (event: ScenePointerEvent) => {
      material.setColor(0, 0, 1, 1);
      const hit = ["click", event.ndcX, event.ndcY, event.pointerType];
      void draw().then(
        () => port.postMessage(hit),
        (error: unknown) => port.postMessage(["error", String(error)]),
      );
    });
    mesh.on("keydown", (event: SceneKeyEvent) => {
      port.postMessage(["key", event.code, event.key, event.modifiers.shift]);
    });
    surface.addEventListener("pointerup", (event) => {
      const { left, width } = surface.getBoundingClientRect();
      port.postMessage(["release", (event.clientX - left) / width]);
    });
    surface.addEventListener("wheel", (wheel) => {
      port.postMessage(["wheel", wheel.deltaX, wheel.deltaY, wheel.deltaMode]);
    });
    port.postMessage(["ready"]);
  }
  self.onmessage = async ({ data }: MessageEvent<WorkerFrame>) => {
    try {
      if (data.controlPort && data.mode) {
        workerCameraControls(data.controlPort, data.mode);
        return;
      }
      if (data.inputPort) {
        acceptInput(data.inputPort);
        return;
      }
      if (data.canvas) {
        renderer =
          data.backend === "webgpu"
            ? new WebgpuRenderer()
            : new WebglRenderer();
        if (data.backend === "webgpu") {
          output = data.canvas.getContext("2d");
          if (!output) throw new Error("Missing worker presentation surface");
        }
        await renderer.initialize({
          canvas: output
            ? new OffscreenCanvas(data.size, data.size)
            : data.canvas,
        });
      }
      renderer.resize(data.size, data.size);
      camera.updateProjectionMatrix(
        data.backend === "webgpu" ? "zero-to-one" : "negative-one-to-one",
      );
      material.setColor(data.green ? 0 : 1, data.green ? 1 : 0, 0, 1);
      size = data.size;
      await draw();
      if (data.completion) Atomics.store(data.completion, 0, 1);
      self.postMessage("drawn");
    } catch (error) {
      self.postMessage(String(error));
    }
  };
}
if (typeof document === "undefined") installWorker();
else
  Object.assign(window, {
    compareWorkerControls,
    connectCanvasInput(canvas: HTMLCanvasElement, worker: Worker) {
      const channel = new MessageChannel();
      const messages: unknown[] = [];
      canvas.addEventListener("keydown", (event) =>
        messages.push(["dom-key", event.code, event.key, event.shiftKey]),
      );
      canvas.addEventListener("wheel", (event) =>
        messages.push([
          "dom-wheel",
          event.deltaX,
          event.deltaY,
          event.deltaMode,
        ]),
      );
      const referenceCamera = new THREE.OrthographicCamera(
        -1,
        1,
        1,
        -1,
        0.1,
        4,
      );
      referenceCamera.position.z = 3;
      referenceCamera.updateMatrixWorld();
      const referenceMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.5, 1.5),
        new THREE.MeshBasicMaterial(),
      );
      const ray = new THREE.Raycaster();
      canvas.addEventListener("click", (event) => {
        const rect = canvas.getBoundingClientRect();
        const pointer = new THREE.Vector2(
          (2 * (event.clientX - rect.left)) / rect.width - 1,
          1 - (2 * (event.clientY - rect.top)) / rect.height,
        );
        ray.setFromCamera(pointer, referenceCamera);
        messages.push([
          "r187",
          pointer.x,
          pointer.y,
          ray.intersectObject(referenceMesh).length > 0,
        ]);
      });
      channel.port1.onmessage = (e) => messages.push(e.data);
      forwardCanvasInput(canvas, channel.port1, {
        preventDefault: ["wheel"],
        capturePointers: true,
      });
      worker.postMessage({ inputPort: channel.port2 }, [channel.port2]);
      return messages;
    },
  });
