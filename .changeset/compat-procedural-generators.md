---
"fourJS": minor
---

Add all 16 `three/addons/generators/*` compatibility add-on routes (`CityGenerator`, `ForestGenerator`, `TerrainGenerator`, `TreeGenerator`, and `generators/city/*`) backed by native `@fourjs/geometry` and `fourJS` procedural builders.

`ForestGenerator` places 5,000 trees by default, not 500,000, because each tree is a separate scene node. `setCameraPosition()` hides distant trees with the r187 `from` and `to` distances.
