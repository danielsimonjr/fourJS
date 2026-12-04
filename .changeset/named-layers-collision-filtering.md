---
"@fourjs/physics": minor
---

Propagate §46 named layers into §24 collision filtering: `Collider.enableLayerFiltering` derives a collider's membership from its node's layer mask and its filter from an authored layer mask, with `syncLayerFilter`, `setLayerFilter` and `disableLayerFiltering` for the live cases.
