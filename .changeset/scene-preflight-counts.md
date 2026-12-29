---
"@fourjs/serialization": patch
---

Reject a null point count from a custom scene reader before constructing nodes. The node and point limits remain independent and opt-in so applications can continue to load large drawings.
