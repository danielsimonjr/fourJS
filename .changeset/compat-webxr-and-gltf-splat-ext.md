---
"fourJS": minor
---

Add the remaining 9 `three/addons/webxr/*` routes (completing `webxr/*` 13/13) and `three/addons/loaders/GLTFGaussianSplatLoaderExtension.js` backed by native `@fourjs/render` `GaussianSplatMesh`.

`GLTFGaussianSplatLoaderExtension` reads the `KHR_gaussian_splatting:*` attributes, returns a `GaussianSplat` and rejects incomplete primitives. It does not decode SPZ-compressed splats.
