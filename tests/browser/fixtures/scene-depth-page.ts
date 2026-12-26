import {
  sceneDepthProbe,
  uiDepthProbe,
} from "../../integration/helpers/scene-depth.js";

function run() {
  try {
    return { ...sceneDepthProbe(), ui: uiDepthProbe() };
  } catch (error) {
    return { error: String(error) };
  }
}

if (typeof document === "undefined") {
  postMessage(run());
} else {
  const worker = new Worker(import.meta.url, { type: "module" });
  const windowResult = run();
  function finish(result: unknown) {
    worker.terminate();
    document.body.setAttribute(
      "data-scene-depth",
      JSON.stringify({ window: windowResult, worker: result }),
    );
  }
  worker.onmessage = (event: MessageEvent<unknown>) => finish(event.data);
  worker.onerror = (event) => finish({ error: event.message });
}
