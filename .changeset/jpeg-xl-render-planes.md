---
"@fourjs/assets": patch
---

Check JPEG XL canvas and frame sizes against the existing render limit before allocating samples. The portable loader now rejects oversized images earlier.
