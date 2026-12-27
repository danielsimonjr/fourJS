---
"@fourjs/assets": patch
---

Speed up Rhino SubD refinement when coordinates have different scales on each axis. Reuse a face total only when all three coordinate sums are exact under the existing ordered-sum rule.
