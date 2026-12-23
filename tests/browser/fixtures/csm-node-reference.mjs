import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/csm-node-reference.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Visibility that an r187 cascaded directional receiver drew, recorded. */
async function measure(gpu) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  return r187("visibility");
}
window.measureCsmNode = measure;
document.body.dataset.csmNodeReference = "ready";
