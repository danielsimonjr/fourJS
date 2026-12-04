---
"fourJS": patch
---

Keep every browser fixture on one three.js module graph (#1486). `screen-coordinate-page.ts` imported `RenderOutputNode` and `ScreenNode` from `three/src/nodes/display/*.js` beside `three/tsl`; that specifier resolves to a second copy of three's node core, so at pixel ratio 2 `Node.build()` recursed until the stack overflowed and the r187 reference rendered black. Both classes are named exports of `three/tsl`, which is where the page now gets them, and the pixel-ratio-2 class row that #1428 had to skip runs on WebGL2 and WebGPU with unchanged tolerances. A new package test scans every file under `tests/browser/fixtures/` and fails a fixture that imports `three/src/` beside `three/tsl` or `three/webgpu`, with one named allowlist entry for the import-free `constants.js` module and a negative self-test that feeds the scanner a synthetic offending import. No package behaviour changed — harness only, ledger delta 0.
