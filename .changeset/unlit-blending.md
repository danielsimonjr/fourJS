---
"@fourjs/render-webgl": patch
---

Honor Material.transparent for unlit mesh draws, including batching, skinning and morph targets. Set transparent to true on applications that previously relied on WebGL inferring transparency from color alpha.
