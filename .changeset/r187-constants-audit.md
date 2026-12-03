---
"@fourjs/math": patch
---

Add the r187 constants audit: `docs/R187-CONSTANTS.md` maps all 211 `export const`
bindings of r187 `src/constants.js` to a fourJS constant, a fourJS string-union member or
a documented no-equivalent reason, and `packages/math/tests/r187-constants.test.ts` reads
the pinned `three@0.187.0` source at test time, failing on a missing row, a changed value,
a stale row or a new r187 export.
