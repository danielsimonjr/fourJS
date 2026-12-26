---
"@fourjs/assets": patch
"@fourjs/render": patch
---

RenderTarget rejects dimensions above 16,384 texels on creation and resize. AssetManager uses the configured text decoder for worker responses.
