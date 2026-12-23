import { createGraphicsAvailabilityMessage } from "fourJS/diagnostics";
import { probeWebgl2Context } from "@fourjs/render-webgl";
import { probeWebgpuAdapter } from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/graphics-probe-page.json" with { type: "json" };

const native = [
  probeWebgl2Context(),
  probeWebgl2Context("srgb"),
  probeWebgl2Context("display-p3"),
  await probeWebgpuAdapter(),
];
const labels = (items: HTMLElement[]) =>
  items.map((el) => el.querySelector("a")?.textContent);
// What r187 reports depends on whether this browser has a WebGPU adapter.
const adapter = Boolean(await navigator.gpu?.requestAdapter());
const r187 = recordedPage(recording);
const { reference, upstreamMessages } = r187<{
  reference: boolean[];
  upstreamMessages: string[];
}>(adapter ? "with a WebGPU adapter" : "without a WebGPU adapter");
const messages = [
  createGraphicsAvailabilityMessage(document, "webgl2", "adapter"),
  createGraphicsAvailabilityMessage(document, "webgpu"),
];
document.body.textContent = JSON.stringify({
  native,
  reference,
  messages: labels(messages),
  upstreamMessages,
});
