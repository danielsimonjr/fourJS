import { canvasTest } from "../fixtures/compat-canvas-check.js";
import { checkComposer } from "../fixtures/compat-composer-check.js";
canvasTest(
  "composes a linear frame, smooths edges and applies one display transfer",
  (page) => checkComposer(page, true),
);
