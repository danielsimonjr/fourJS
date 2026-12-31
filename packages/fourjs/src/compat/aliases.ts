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
    "three/addons/textures/FlakesTexture.js":
      prefix + "addons/textures/FlakesTexture.js",
    "three/addons/lights/LightProbeGenerator.js":
      prefix + "addons/lights/LightProbeGenerator.js",
    "three/addons/csm/CSMFrustum.js": prefix + "addons/csm/CSMFrustum.js",
    "three/addons/csm/CSM.js": prefix + "addons/csm/CSM.js",
    "three/addons/csm/CSMHelper.js": prefix + "addons/csm/CSMHelper.js",
    "three/addons/misc/ConvexObjectBreaker.js":
      prefix + "addons/misc/ConvexObjectBreaker.js",
    "three/addons/utils/GeometryCompressionUtils.js":
      prefix + "addons/utils/GeometryCompressionUtils.js",
    "three/addons/utils/MeshletGeometryUtils.js":
      prefix + "addons/utils/MeshletGeometryUtils.js",
    "three/addons/utils/UVsDebug.js": prefix + "addons/utils/UVsDebug.js",
    "three/addons/tsl/math/Bayer.js": prefix + "addons/tsl/math/Bayer.js",
    "three/addons/tsl/math/curlNoise.js":
      prefix + "addons/tsl/math/curlNoise.js",
    "three/addons/tsl/math/voronoiNoise.js":
      prefix + "addons/tsl/math/voronoiNoise.js",
    "three/addons/tsl/utils/GroundedSkybox.js":
      prefix + "addons/tsl/utils/GroundedSkybox.js",
    "three/addons/tsl/utils/RNoise.js": prefix + "addons/tsl/utils/RNoise.js",
    "three/addons/tsl/utils/Raymarching.js":
      prefix + "addons/tsl/utils/Raymarching.js",
    "three/addons/tsl/utils/SoftParticles.js":
      prefix + "addons/tsl/utils/SoftParticles.js",
    "three/addons/tsl/utils/SpecularHelpers.js":
      prefix + "addons/tsl/utils/SpecularHelpers.js",
    "three/addons/tsl/utils/TAAUtils.js":
      prefix + "addons/tsl/utils/TAAUtils.js",
    "three/addons/tsl/shadows/TileShadowNode.js":
      prefix + "addons/tsl/shadows/TileShadowNode.js",
    "three/addons/tsl/shadows/TileShadowNodeHelper.js":
      prefix + "addons/tsl/shadows/TileShadowNodeHelper.js",
    "three/addons/tsl/WebGLNodesHandler.js":
      prefix + "addons/tsl/WebGLNodesHandler.js",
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
