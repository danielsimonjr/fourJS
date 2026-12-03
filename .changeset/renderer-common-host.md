---
"@fourjs/render": minor
---

Add the host renderer utilities r187 keeps in `src/renderers/common/`:
`Color4` (four linear-light components, alpha defaulting to one), `ChainMap`
(weak, object-keyed paths), `RendererBlendMode` (a mode plus blend factors),
`InspectorBase` (lifecycle and typed `dispose` event) and the frozen
`rendererUtils` namespace of save/reset/restore helpers for a renderer and a
scene. The state helpers take a structural `RenderStateHost`, so any fourJS
`Renderer` is assignable and a backend reports only the members it can.
