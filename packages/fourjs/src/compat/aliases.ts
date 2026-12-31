/** Exact routes for a bundler, import map generator or Node resolve hook.
 * Workspace tests pass "fourJS" for the package name.
 */
export function threeAliases(packageName = "@danielsimonjr/fourjs") {
  const prefix = packageName + "/compat/";
  return Object.freeze({
    three: prefix + "three",
    "three/webgpu": prefix + "webgpu",
    "three/addons/controls/OrbitControls.js":
      prefix + "addons/controls/OrbitControls.js",
    "three/addons/controls/MapControls.js":
      prefix + "addons/controls/MapControls.js",
    "three/addons/controls/TransformControls.js":
      prefix + "addons/controls/TransformControls.js",
    "three/addons/loaders/GLTFLoader.js":
      prefix + "addons/loaders/GLTFLoader.js",
    "three/addons/exporters/GLTFExporter.js":
      prefix + "addons/exporters/GLTFExporter.js",
    "three/tsl": prefix + "tsl",
    "three/addons/math/ImprovedNoise.js":
      prefix + "addons/math/ImprovedNoise.js",
    "three/addons/math/SimplexNoise.js": prefix + "addons/math/SimplexNoise.js",
    "three/addons/loaders/PLYLoader.js": prefix + "addons/loaders/PLYLoader.js",
    "three/addons/loaders/STLLoader.js": prefix + "addons/loaders/STLLoader.js",
    "three/addons/loaders/XYZLoader.js": prefix + "addons/loaders/XYZLoader.js",
    "three/addons/misc/Volume.js": prefix + "addons/misc/Volume.js",
    "three/addons/misc/VolumeSlice.js": prefix + "addons/misc/VolumeSlice.js",
    "three/addons/misc/MorphAnimMesh.js":
      prefix + "addons/misc/MorphAnimMesh.js",
    "three/addons/misc/MorphBlendMesh.js":
      prefix + "addons/misc/MorphBlendMesh.js",
    "three/addons/misc/TileCreasedNormalsPlugin.js":
      prefix + "addons/misc/TileCreasedNormalsPlugin.js",
    "three/addons/materials/WoodNodeMaterial.js":
      prefix + "addons/materials/WoodNodeMaterial.js",
    "three/addons/materials/LDrawConditionalLineMaterial.js":
      prefix + "addons/materials/LDrawConditionalLineMaterial.js",
    "three/addons/materials/LDrawConditionalLineNodeMaterial.js":
      prefix + "addons/materials/LDrawConditionalLineNodeMaterial.js",
    "three/addons/utils/WebGLTextureUtils.js":
      prefix + "addons/utils/WebGLTextureUtils.js",
    "three/addons/utils/WebGPUTextureUtils.js":
      prefix + "addons/utils/WebGPUTextureUtils.js",
  });
}

/** Exact regular expressions for Vite and Rollup's alias plugin. */
export function threeViteAliases(packageName?: string) {
  return Object.entries(threeAliases(packageName)).map(
    ([name, replacement]) => ({
      find: new RegExp("^" + name.replaceAll(".", "\\.") + "$"),
      replacement,
    }),
  );
}
