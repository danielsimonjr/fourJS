---
"@fourjs/geometry": patch
---

Check the ear diagonal first during polygon triangulation to avoid unnecessary neighbor lookups. Triangle ordering, winding and work limits stay unchanged.
