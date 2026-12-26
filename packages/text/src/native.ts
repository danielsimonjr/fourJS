/** Optional four-script TypeScript shaping and paragraph bidi support (§56). */
import { shapeParagraphWithBidi } from "./bidi.js";
import { registerDefaultParagraphBidi } from "./text-layout.js";
registerDefaultParagraphBidi(shapeParagraphWithBidi);
export { NativeShapingEngine } from "./native-shaping.js";
