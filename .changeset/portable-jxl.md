---
"@fourjs/assets": patch
---

The portable JPEG XL loader now decodes Modular and VarDCT frames in TypeScript without the hdrify dependency. It keeps native browser decoding first, checks reconstruction and feature work, and returns the first displayed frame as straight linear RGBA16F. The assets README lists the portable limits.
