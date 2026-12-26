---
"@fourjs/text": major
"fourJS": major
---

Replace the optional HarfBuzz adapter with TypeScript shaping for horizontal Latin, Greek, Cyrillic and Arabic. Change imports from `@fourjs/text/harfbuzz` or `fourJS/text/harfbuzz` to the corresponding `/native` entry and construct `new NativeShapingEngine()` without fetching WASM. For other scripts or unsupported features, supply a compatible `ShapingEngine` to layout. See the text package migration guide for font and feature limitations.
