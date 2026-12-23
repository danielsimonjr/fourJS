---
"@fourjs/assets": minor
"fourJS": minor
---

Decode Rhino 3DM files in TypeScript. **Breaking:** `createRhinoLoader(options?)` no longer takes a rhino3dm codec as its first argument, and applications no longer need the rhino3dm JavaScript or WebAssembly files. The loader reads Rhino 2 to Rhino 8 archives and refuses damaged ones with `UNTRUSTED_INPUT_REJECTED`. Objects without an id get the same generated id on every load.
