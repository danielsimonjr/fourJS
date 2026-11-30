`cubes_with_mirroring_and_pivot.fbx` is an original ASCII [Assimp test model](https://github.com/assimp/assimp/blob/822c853f5e8b6534fb6a4ed7c9c489acd3cf58d0/test/models/FBX/cubes_with_mirroring_and_pivot.fbx). The binary [RotationTest model](https://github.com/mrdoob/three.js/blob/r187/examples/models/fbx/RotationTest.fbx) comes from Three.js r187. Both repository licenses accompany the models.

`pivots.fbx` exercises nonuniform scale inheritance, pre/post Euler rotation and translated scaling and rotation pivots. The matrix fixture records each model’s sixteen `matrixWorld` elements from npm Three.js r187 after `FBXLoader.parse` and `updateMatrixWorld(true)`, keyed by its source object identifier.

The binary [vertex-colored cube](https://github.com/mrdoob/three.js/blob/r187/examples/models/fbx/vCube.fbx) is also from Three.js r187. The corner signatures come from Three.js. Each hashes the unique, lexicographically sorted tuples of position, normal, primary UV and optional linear RGB, rounded to four decimal places. Material IDs and alpha have separate authored tests.

The binary [morph_test model](https://github.com/mrdoob/three.js/blob/r187/examples/models/fbx/morph_test.fbx) is from Three.js r187. Its expected shape signature hashes the sorted unique base-position and relative-position tuples from its Three.js morph buffer, rounded to five decimal places.

The animated world matrices in `animated-world.json` were sampled from the RotationTest take using Three.js r187's AnimationMixer at the listed times in seconds.

The binary [animation_with_skeleton.fbx](https://github.com/assimp/assimp/blob/822c853f5e8b6534fb6a4ed7c9c489acd3cf58d0/test/models/FBX/animation_with_skeleton.fbx) comes from Assimp under the included license. The scene tests compare a weighted vertex on its fourteen-joint mesh against Three.js r187 before and after moving Bone.003.
