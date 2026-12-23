import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/sun-shadow-reference.json" with { type: "json" };

const recorded = recordedPage(recording);

// r187's GPU cascade weights, and the shadow of a real plane near the solar
// range limit, at five depths across each transition.
window.measureSunShadow = (gpu) => recorded(gpu ? "webgpu" : "webgl");
document.body.dataset.sunShadowReference = "ready";
