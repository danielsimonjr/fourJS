---
"@fourjs/geometry": minor
"@fourjs/render": patch
---

Fill crossing and touching contours by §51's fill rule. `Path.fillRings` now
builds the planar arrangement of a path whose edges cross or touch: it splits
every edge where another edge crosses it or ends on it, keeps the pieces that
bound a filled face, stitches them back into simple rings and groups the rings
into regions and holes. Every crossing becomes a vertex, so §52's tessellator
accepts the result.

The bowtie `(0,0)-(1,1)-(0,1)-(1,0)` fills its **two lobes under both rules**
(windings +1 and −1, and neither rule reads the sign), total area `0.5`. A
pentagram's centre pentagon winds twice, so nonzero fills the whole star
(`1.122570`) and even-odd leaves only its five points (`0.775677`). Two
same-direction overlapping squares fill `7` under nonzero and `6` under
even-odd; the opposite-direction pair is empty in the overlap under both; two
squares sharing a vertex or an edge stay two triangulable regions totalling `2`.

`Polygon` consequently no longer refuses a self-intersecting outline — it draws
the fill rule's answer through `Path.fillRings`. Areas and interior points are
asserted from the triangulated output against r187 `ShapeUtils.area` and
`ShapePath.toShapes`, and `tests/browser/path-bowtie.spec.ts` paints the
pentagram under both rules on WebGL 2 and probes the centre pixel.
