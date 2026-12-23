import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/sky-disc-reference.json" with { type: "json" };

const recorded = recordedPage(recording);
/** Solar-disc radiance at strengths 0, 0.125, 0.5 and 1, from the shader of the same r187 backend. */
export function referenceDisc(gpu: boolean) {
  return recorded<number[][]>(gpu ? "webgpu" : "webgl");
}
