/** Optional wasm adapter; absent from the default barrel. */
import "../shaped-layout-register.js";
import { shapeParagraphWithBidi } from "../bidi.js";
import { registerDefaultParagraphBidi } from "../text-layout.js";
import { HarfBuzzShapingEngine } from "./harfbuzz-shaping-engine.js";

registerDefaultParagraphBidi(shapeParagraphWithBidi);

export { HarfBuzzShapingEngine };
export type { HarfBuzzShapingEngineOptions } from "./harfbuzz-shaping-engine.js";
