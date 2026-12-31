---
"fourJS": minor
"@fourjs/scene": minor
"@fourjs/render": minor
"@fourjs/render-webgl": minor
"@fourjs/render-webgpu": minor
---

Set the canvas drawing-buffer size, viewport and scissor independently on WebGL2 and WebGPU. Native `Viewport.scissor` clips clears and per-object draws while preserving camera projection and shader viewport dimensions.

Use `EffectRenderPass.scissor` to limit output conversion to one pane and preserve earlier panes when changing exposure. WebGPU now honors destination rectangles for built-in effects as well as shader graphs.
