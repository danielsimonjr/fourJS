---
"fourJS": minor
---

Light Object JSON round-trip comparisons against r187 `ObjectLoader` for all
seven light types (`AmbientLight`, `DirectionalLight`, `PointLight`,
`SpotLight`, `HemisphereLight`, `RectAreaLight`, `LightProbe`) in both
directions, including colour, intensity, distance and decay, spot angle and
penumbra, rect width and height, the hemisphere ground colour, directional and
spot target binding, all 27 probe coefficients and the 16 local matrix elements.

The Object JSON light reader now starts an unpositioned `DirectionalLight`,
`SpotLight` or `HemisphereLight` at `Object3D.DEFAULT_UP` like r187's
constructors, so a record without a transform lights downward instead of along
−Z. The writer refuses non-finite light scalars, probe coefficients and colour
channels rather than exporting JSON `null`, and scenes with a non-finite
ambient term fail the export for the same reason.
