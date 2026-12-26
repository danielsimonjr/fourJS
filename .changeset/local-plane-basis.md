---
"@fourjs/physics": patch
---

Resolve local physics planes consistently across direction scales. Reject parallel diagonal axes before building the orientation. Preserve independently assigned joint anchors and convert teleports, spin and inherited velocities to solver coordinates. Clear obsolete inertia warnings.
