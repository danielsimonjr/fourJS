---
"@fourjs/assets": patch
---

The bounded PNG, JPEG, WebP, AVIF and Basis adapters now discard failed Wasm instances. A later valid image can load through the same adapter with a fresh heap and the original memory limits.
