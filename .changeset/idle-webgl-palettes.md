---
"@fourjs/render-webgl": patch
---

Release unused joint palette textures and staging arrays after WebGL renders and picking updates. Rigs that share an active palette size keep reusing its storage.
