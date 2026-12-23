import { RendererRegistry, resolveRenderer } from "@fourjs/render";
import { registerWebglRenderer } from "@fourjs/render-webgl";
import { registerWebgpuRenderer } from "@fourjs/render-webgpu";
import { InspectorSettings } from "fourJS/diagnostics";

const native = new InspectorSettings(document.querySelector("#native"));
const application = { exposure: 1 };
native.register("Exposure", (panel) =>
  panel.addNumber(
    "Exposure value",
    () => application.exposure,
    (value) => {
      application.exposure = value;
    },
  ),
);
window.settingsState = () => application.exposure;

// The first renderer choice of three r187: WebGPU where the browser has an adapter.
window.availableBackend = async () =>
  (await navigator.gpu?.requestAdapter()) ? "webgpu" : "webgl2";

window.inspectBackendPreference = async () => {
  const registry = new RendererRegistry();
  registerWebglRenderer(registry);
  registerWebgpuRenderer(registry);
  const renderer = await resolveRenderer(
    native.rendererSelection,
    { canvas: document.createElement("canvas") },
    registry,
  );
  try {
    return [native.rendererSelection, renderer.capabilities.backend];
  } finally {
    renderer.dispose();
  }
};
