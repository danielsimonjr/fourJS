---
"@fourjs/geometry": patch
---

Speed up path fills by indexing distinct vertices on large rings. Keep both regions when two rings meet at a corner. The vertex index preserves the existing pair budget and split order.
