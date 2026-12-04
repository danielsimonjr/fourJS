---
"@fourjs/geometry": minor
---

Land the §51 offset path: `Path.offset(distance, options)` returns a new `Path`
of straight segments offset perpendicular to every subpath's direction of
travel (positive to the right of travel, so a counter-clockwise ring grows),
with §58's miter, bevel and round joins and the stroke band's miter-limit
fallback, crossing corners taken at the offset lines' intersection, and §58's
butt, round and square caps on the closed ribbon an open subpath offsets to
(#1413a, Part of #1413). A centred unit square offset by 0.5 is the side-2
miter square; the bevel join gives the eight-vertex ring with 0.5·√2 chamfers.
The package test asserts the exact vertices on the CPU and pins the offset
ring's winding on r187 `ShapeUtils.isClockWise`; the browser spec paints both
joins' results as filled `PathShape`s on WebGL 2 and probes the pixel region
the chamfer removes.
