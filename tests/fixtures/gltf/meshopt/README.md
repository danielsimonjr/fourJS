The two GLBs retain the original compressed bytes from Khronos Group’s CC0 MeshoptCubeTest, pinned to revision e124e8d8d7330a5372bc2b4d00d39a4a9d7997ea. Each keeps one cube and one rotation channel. Other scene objects and textures were removed, and the source buffer ranges were repacked into GLB containers.

The KHR fixture uses Cube_21 and the version-one filtered rotation track. It exercises the exponential, octahedral, color, and quaternion filters. The EXT fixture uses Cube_5 and the compatible version-zero rotation track under the EXT extension name. Three.js r187’s GLTFLoader produced the reference geometry, indices and animation values in the test.

`recorded-codec.ts` stands in for the meshoptimizer decoder and encoder. It replays the byte pairs in `recorded/codec.json`, which cover both GLBs and the small position buffer of the loader tests, and throws on any other input. `tools/reference/record-meshoptimizer.mjs` records them.

[Source model and license](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/e124e8d8d7330a5372bc2b4d00d39a4a9d7997ea/Models/MeshoptCubeTest)
