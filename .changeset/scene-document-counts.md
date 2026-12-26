---
"@fourjs/serialization": minor
"fourJS": minor
---

`instantiateScene` and `instantiateSceneNodes` accept optional limits on nodes and explicit shape points across a document. The reader checks the limits before constructing the first live node. Existing loads retain their previous behavior.
