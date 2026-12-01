---
"@fourjs/scene": minor
"@fourjs/render": minor
"@fourjs/serialization": minor
"fourJS": minor
---

Add inherited group draw ordering to scene traversal, material sections and static batching. The optimizer keeps groups independently editable by default and can combine rigid groups at the same priority with `toBatchedMesh({ groupOrder: "static" })`. Preserve authored and inherited group orders through Three.js ObjectLoader JSON, native scene files and scene copies.
