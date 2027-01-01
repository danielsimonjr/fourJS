---
"fourJS": minor
---

Add all 10 remaining `three/addons/misc/*` compatibility routes (`RollerCoaster`, `Sculptor`, `SculptorMesh`, `SculptorTools`, `SculptorUtils`, `MD2Character`, `MD2CharacterComplex`, `ProgressiveLightMap`, `ProgressiveLightMapGPU`, `GPUComputationRenderer`) backed by native fourJS modules.

`GPUComputationRenderer` textures, the `ProgressiveLightMap` atlas and `Sculptor` edits reach the rendered mesh. MD2 character meshes take part in `traverse()` and raycasts. `Md2Character.syncWeapon()` and `Md2CharacterComplex.updateBehaviors()` and `updateAnimations()` are new.
