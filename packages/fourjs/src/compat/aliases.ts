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
    "three/addons/tsl/display/AnaglyphPassNode.js":
      prefix + "addons/tsl/display/AnaglyphPassNode.js",
    "three/addons/tsl/display/FSR1Node.js":
      prefix + "addons/tsl/display/FSR1Node.js",
    "three/addons/tsl/display/GTAONode.js":
      prefix + "addons/tsl/display/GTAONode.js",
    "three/addons/tsl/display/GodraysNode.js":
      prefix + "addons/tsl/display/GodraysNode.js",
    "three/addons/tsl/display/LensflareNode.js":
      prefix + "addons/tsl/display/LensflareNode.js",
    "three/addons/tsl/display/OITPassNode.js":
      prefix + "addons/tsl/display/OITPassNode.js",
    "three/addons/tsl/display/ParallaxBarrierPassNode.js":
      prefix + "addons/tsl/display/ParallaxBarrierPassNode.js",
    "three/addons/tsl/display/RecurrentDenoiseNode.js":
      prefix + "addons/tsl/display/RecurrentDenoiseNode.js",
    "three/addons/tsl/display/RetroPassNode.js":
      prefix + "addons/tsl/display/RetroPassNode.js",
    "three/addons/tsl/display/SMAANode.js":
      prefix + "addons/tsl/display/SMAANode.js",
    "three/addons/tsl/display/SSAAPassNode.js":
      prefix + "addons/tsl/display/SSAAPassNode.js",
    "three/addons/tsl/display/SSAONode.js":
      prefix + "addons/tsl/display/SSAONode.js",
    "three/addons/tsl/display/SSGINode.js":
      prefix + "addons/tsl/display/SSGINode.js",
    "three/addons/tsl/display/SSRNode.js":
      prefix + "addons/tsl/display/SSRNode.js",
    "three/addons/tsl/display/SSSNode.js":
      prefix + "addons/tsl/display/SSSNode.js",
    "three/addons/tsl/display/StereoCompositePassNode.js":
      prefix + "addons/tsl/display/StereoCompositePassNode.js",
    "three/addons/tsl/display/StereoPassNode.js":
      prefix + "addons/tsl/display/StereoPassNode.js",
    "three/addons/tsl/display/TAAUNode.js":
      prefix + "addons/tsl/display/TAAUNode.js",
    "three/addons/tsl/display/TRAANode.js":
      prefix + "addons/tsl/display/TRAANode.js",
    "three/addons/tsl/display/TemporalReprojectNode.js":
      prefix + "addons/tsl/display/TemporalReprojectNode.js",
    "three/addons/tsl/display/TransitionNode.js":
      prefix + "addons/tsl/display/TransitionNode.js",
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
