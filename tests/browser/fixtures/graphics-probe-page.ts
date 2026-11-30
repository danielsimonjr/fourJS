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
document.body.textContent = JSON.stringify({ native, reference });
