---
"@fourjs/assets": patch
---

Speed up Rhino SubD refinement for faces with repeated corners or inexact sums. Preserve the order of floating-point additions and skip every occurrence of either edge endpoint.
