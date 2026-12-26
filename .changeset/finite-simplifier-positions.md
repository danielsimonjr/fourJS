---
"@fourjs/geometry": patch
---

`simplifyGeometryByVertexCount` rejects non-finite coordinates introduced by in-place edits before probing the position table. Positive and negative zero still match along seams.
