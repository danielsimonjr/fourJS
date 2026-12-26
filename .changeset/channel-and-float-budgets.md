---
"@fourjs/assets": patch
---

OpenEXR now limits aggregate uncompressed channel data to 256 MiB per selected part, including unused channels and deep sample counts. Raise `maximumChannelBytes` for larger multi-AOV files. TIFF now reads associated alpha one block at a time. Its `maximumFloatScratchBytes` limit defaults to 64 MiB for the combined predictor row and alpha buffer.
