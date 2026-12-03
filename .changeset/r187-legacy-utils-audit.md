---
"@fourjs/core": patch
---

Add the r187 legacy utility audit: `docs/R187-LEGACY-UTILS.md` maps the core
`three` route's 16 module-level utility helpers plus the deprecated `Clock` and
`Source` names to a fourJS export or a documented no-equivalent reason, and
`packages/core/tests/r187-legacy-utils.test.ts` derives the row set from the
installed `three@0.187.0` bundle at test time, resolving mapped rows through a
fourJS export scan and exercising mapped behaviour against r187.
