import { forwardCanvasInput, WorkerCanvasInput } from "@fourjs/input";
import { PerspectiveCamera } from "@fourjs/scene";
import { MapControls, TrackballControls, type MapControlSurface } from "fourJS";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/offscreen-camera-controls.json" with { type: "json" };

const recorded = recordedPage(recording);

type Control = "map" | "trackball";
function createControl(mode: Control, surface: MapControlSurface) {
  const camera = new PerspectiveCamera({
    fieldOfView: Math.PI / 3,
    aspect: 4 / 3,
  });
  camera.position.set(0, 4, 6);
  const controls =
    mode === "map"
      ? new MapControls(camera, undefined, surface)
      : new TrackballControls(camera, surface);
  if (controls instanceof TrackballControls) controls.staticMoving = true;
  return {
    sample() {
      controls.update();
      const { position, rotation } = camera;
      const { target } = controls;
      return [
        position.x,
        position.y,
        position.z,
        rotation.x,
        rotation.y,
        rotation.z,
        rotation.w,
        target.x,
        target.y,
        target.z,
      ];
    },
    close() {
      controls.dispose();
    },
  };
}

/** Runs the same controls in the rendering worker that the browser attaches to a reference canvas. */
export function workerCameraControls(port: MessagePort, mode: Control) {
  const surface = new WorkerCanvasInput(port),
    controls = createControl(mode, surface);
  let menu: number[] = [];
  surface.addEventListener("contextmenu", (event) => {
    const bounds = surface.getBoundingClientRect();
    menu = [
      event.button,
      event.clientX - bounds.left,
      event.clientY - bounds.top,
      Number(event.defaultPrevented),
    ];
  });
  port.addEventListener("message", (e) => {
    if (e.data === "menu") port.postMessage({ reply: "menu", state: menu });
    if (e.data === "sample")
      port.postMessage({ reply: "sample", state: controls.sample() });
    if (e.data === "close") {
      controls.close();
      surface.dispose();
      port.postMessage({ reply: "close" });
      port.close();
    }
  });
}

/** Connects a real browser event surface and a separate main-thread camera as a gesture oracle. */
export function compareWorkerControls(
  canvas: HTMLCanvasElement,
  worker: Worker,
  mode: Control,
) {
  const referenceCanvas = document.createElement("canvas");
  referenceCanvas.id = "direct-control";
  referenceCanvas.style.cssText = canvas.style.cssText;
  referenceCanvas.style.left = "205px";
  referenceCanvas.tabIndex = 0;
  document.body.append(referenceCanvas);
  canvas.style.touchAction = "pan-y";
  const reference = createControl(mode, referenceCanvas);
  const r187 = recorded.inOrder(mode);

  const { port1, port2 } = new MessageChannel();
  const host = forwardCanvasInput(canvas, port1, {
    capturePointers: true,
    preventDefault: ["wheel", "contextmenu"],
  });
  worker.postMessage({ controlPort: port2, mode }, [port2]);
  function command(name: string) {
    return new Promise<number[]>((resolve) => {
      const receive = (
        event: MessageEvent<{ reply?: string; state?: number[] } | undefined>,
      ) => {
        if (event.data?.reply !== name) return;
        port1.removeEventListener("message", receive);
        resolve(event.data.state ?? []);
      };
      port1.addEventListener("message", receive);
      port1.postMessage(name);
    });
  }
  return {
    menu: () => command("menu"),
    async sample() {
      return {
        direct: reference.sample(),
        worker: await command("sample"),
        upstream: r187("pose"),
      };
    },
    async close() {
      await command("close");
      host.dispose();
      port1.close();
      reference.close();
      referenceCanvas.remove();
    },
  };
}
