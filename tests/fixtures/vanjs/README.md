# VanJS browser tests

This directory contains [test/van.test.js](https://github.com/vanjs-org/van/blob/842b68d5667b5f6e5354773fcb47fe775e56f540/test/van.test.js)
from vanjs-core 1.6.2 and its [MIT license](LICENSE). The suite runs as
an ES module in [Playwright](../../browser/van.spec.ts) with local routes.
The test page uses the built fourJS exports and runs every cleanup test.

To update, review the new upstream revision, copy its browser suite and
license together with the matching runtime and declarations into the
locations tracked by `tools/apply-publish-names.test.mjs`, check the Git
blob IDs and review any changes to the production and debug case counts.
