---
"fourJS": minor
---

Add `dispose()` to glTF instances. Release generated meshes and materials at the end of each import, retaining shared geometry and textures until the last instance is disposed.
