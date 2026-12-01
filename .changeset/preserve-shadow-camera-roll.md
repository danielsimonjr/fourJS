---
"@fourjs/scene": patch
"@fourjs/render": patch
"fourJS": patch
---

Preserve authored up directions on imported Three.js shadow cameras. Directional and spot shadow projections now retain the camera's roll when the light target moves. Point shadows keep their fixed cube-face orientations.
