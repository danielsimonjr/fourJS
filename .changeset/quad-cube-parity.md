---
"@fourjs/render": minor
---

Added `QuadMesh` and `CubeRenderTarget`, the fullscreen-triangle and cube-capture primitives of the r187 `renderers/common` family. `QuadMesh` draws r187's fullscreen triangle attribute data through a per-instance orthographic camera into an explicit render target; `CubeRenderTarget(size)` captures a scene into six faces in GL cube face order and publishes a cube texture, refusing non-positive sizes and incomplete readbacks.
