---
"@fourjs/core": minor
"@fourjs/diagnostics": patch
"@fourjs/physics": patch
"@fourjs/physics-soft": patch
---

Use one numeric checksum encoder for diagnostics and physics. The core package exports CHECKSUM_SEED and appendChecksumFloat. Soft-body checksums reject values that cannot be quantized safely. Valid replay digests stay unchanged.
