---
"@fourjs/text": patch
---

Restore `layoutText` quad placement for OpenType MSDF atlases: when `leftBearing` records negative LSB ink, glyph quads are offset left of the pen on the plain, wrapped, and shaped layout paths (`x0 = pen − leftBearing · scale`).
