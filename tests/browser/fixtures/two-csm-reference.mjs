import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/two-csm-reference.json" with { type: "json" };
const recorded = recordedPage(recording);

window.measureTwoCsm = async (gpu) => recorded(gpu ? "webgpu" : "webgl");
document.body.dataset.twoCsm = "ready";
