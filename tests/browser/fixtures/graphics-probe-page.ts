import { createGraphicsAvailabilityMessage } from "fourJS/diagnostics";
import { probeWebgl2Context } from "@fourjs/render-webgl";
import { probeWebgpuAdapter } from "@fourjs/render-webgpu";
import WebGL from "three/addons/capabilities/WebGL.js";
import WebGPU from "three/addons/capabilities/WebGPU.js";

const native = [
  probeWebgl2Context(),
  probeWebgl2Context("srgb"),
  probeWebgl2Context("display-p3"),
  await probeWebgpuAdapter(),
];
const reference = [
  WebGL.isWebGL2Available(),
  WebGL.isColorSpaceAvailable("srgb"),
  WebGL.isColorSpaceAvailable("display-p3"),
  WebGPU.isAvailable(),
];
const messages = [
  createGraphicsAvailabilityMessage(document, "webgl2", "adapter"),
  createGraphicsAvailabilityMessage(document, "webgpu"),
];
const upstreamMessages = [
  WebGL.getWebGL2ErrorMessage(),
  WebGPU.getErrorMessage(),
];
const labels = (items: HTMLElement[]) =>
  items.map((el) => el.querySelector("a")?.textContent);
document.body.textContent = JSON.stringify({
  native,
  reference,
  messages: labels(messages),
  upstreamMessages: labels(upstreamMessages),
});
