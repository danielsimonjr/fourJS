---
"@fourjs/assets": minor
---

Set `AssetManagerOptions.maximumWorkerReplyBytes` to bound decoded worker replies independently of downloads. Omitting it retains the existing `maximumBytes` limit and error context.
