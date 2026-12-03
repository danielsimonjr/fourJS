---
"@fourjs/render": minor
---

Added `PmremGenerator` and `createPmremCube`, the native counterpart of the `PMREMGenerator` class `three/tsl` exports. The generator captures a scene through the cube render target and prefilters its six faces with r187's VNDF GGX arithmetic — importance sampling for the sharp levels, a source-mip integration for the three roughest — and publishes a cube texture whose level 0 is the unfiltered capture and whose `radianceMips` hold the rough levels, continuing to the 1×1 faces because a fourJS cube chain must reach them.
