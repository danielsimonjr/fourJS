The three original LWO2 binary fixtures come from [Assimp at 822c853](https://github.com/assimp/assimp/tree/822c853f5e8b6534fb6a4ed7c9c489acd3cf58d0/test/models/LWO/LWO2). The repository license is included alongside them.

The vertex-stream digests in the loader tests come from npm Three.js r187 LWOLoader. Each digest covers the entire ordered, indexed triangle stream as little-endian float32 XYZ. For the reference reader, the hierarchy fixture’s complete layer records were reordered parent-first. The native test reads the original child-first file.
