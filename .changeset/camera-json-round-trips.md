---
"fourJS": minor
---

Camera Object JSON round-trip comparisons against r187 `ObjectLoader` for
`PerspectiveCamera` and `OrthographicCamera` (lens fields, tiled views, layers,
up and the 16 local matrix elements, both directions). The Object JSON camera
reader now assigns a serialized view tile verbatim like r187's loader and only
recomputes the projection, so an aspect authored after tiling or a tile r187
cleared keeps its stored value instead of being re-derived from the tile's full
image.
