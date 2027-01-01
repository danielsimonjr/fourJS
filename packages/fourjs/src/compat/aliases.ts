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
    "three/addons/transpiler/AST.js": prefix + "addons/transpiler/AST.js",
    "three/addons/transpiler/GLSLDecoder.js":
      prefix + "addons/transpiler/GLSLDecoder.js",
    "three/addons/transpiler/Linker.js": prefix + "addons/transpiler/Linker.js",
    "three/addons/transpiler/ShaderToyDecoder.js":
      prefix + "addons/transpiler/ShaderToyDecoder.js",
    "three/addons/transpiler/TSLEncoder.js":
      prefix + "addons/transpiler/TSLEncoder.js",
    "three/addons/transpiler/Transpiler.js":
      prefix + "addons/transpiler/Transpiler.js",
    "three/addons/transpiler/TranspilerUtils.js":
      prefix + "addons/transpiler/TranspilerUtils.js",
    "three/addons/transpiler/WGSLEncoder.js":
      prefix + "addons/transpiler/WGSLEncoder.js",
    "three/addons/loaders/TTFLoader.js": prefix + "addons/loaders/TTFLoader.js",
    "three/addons/objects/GaussianSplat.js":
      prefix + "addons/objects/GaussianSplat.js",
    "three/addons/utils/GaussianSplatUtils.js":
      prefix + "addons/utils/GaussianSplatUtils.js",
    "three/addons/renderers/Projector.js":
      prefix + "addons/renderers/Projector.js",
    "three/addons/renderers/SVGRenderer.js":
      prefix + "addons/renderers/SVGRenderer.js",
    "three/addons/webxr/VRButton.js": prefix + "addons/webxr/VRButton.js",
    "three/addons/webxr/ARButton.js": prefix + "addons/webxr/ARButton.js",
    "three/addons/webxr/XRButton.js": prefix + "addons/webxr/XRButton.js",
    "three/addons/webxr/Text2D.js": prefix + "addons/webxr/Text2D.js",
    "three/addons/tsl/lighting/data/AmbientLightDataNode.js":
      prefix + "addons/tsl/lighting/data/AmbientLightDataNode.js",
    "three/addons/tsl/lighting/data/DirectionalLightDataNode.js":
      prefix + "addons/tsl/lighting/data/DirectionalLightDataNode.js",
    "three/addons/tsl/lighting/data/HemisphereLightDataNode.js":
      prefix + "addons/tsl/lighting/data/HemisphereLightDataNode.js",
    "three/addons/tsl/lighting/data/PointLightDataNode.js":
      prefix + "addons/tsl/lighting/data/PointLightDataNode.js",
    "three/addons/tsl/lighting/data/SpotLightDataNode.js":
      prefix + "addons/tsl/lighting/data/SpotLightDataNode.js",
    "three/addons/tsl/lighting/DynamicLightsNode.js":
      prefix + "addons/tsl/lighting/DynamicLightsNode.js",
    "three/addons/tsl/lighting/ClusteredLightsNode.js":
      prefix + "addons/tsl/lighting/ClusteredLightsNode.js",
    "three/addons/tsl/lighting/LightProbeGridNode.js":
      prefix + "addons/tsl/lighting/LightProbeGridNode.js",
    "three/addons/tsl/display/BleachBypass.js":
      prefix + "addons/tsl/display/BleachBypass.js",
    "three/addons/tsl/display/Sepia.js": prefix + "addons/tsl/display/Sepia.js",
    "three/addons/tsl/display/Shape.js": prefix + "addons/tsl/display/Shape.js",
    "three/addons/tsl/display/CRT.js": prefix + "addons/tsl/display/CRT.js",
    "three/addons/tsl/display/boxBlur.js":
      prefix + "addons/tsl/display/boxBlur.js",
    "three/addons/tsl/display/hashBlur.js":
      prefix + "addons/tsl/display/hashBlur.js",
    "three/addons/tsl/display/radialBlur.js":
      prefix + "addons/tsl/display/radialBlur.js",
    "three/addons/tsl/display/depthAwareBlend.js":
      prefix + "addons/tsl/display/depthAwareBlend.js",
    "three/addons/tsl/display/depthAwareBlur.js":
      prefix + "addons/tsl/display/depthAwareBlur.js",
    "three/addons/tsl/display/lensDirt.js":
      prefix + "addons/tsl/display/lensDirt.js",
    "three/addons/tsl/display/MotionBlur.js":
      prefix + "addons/tsl/display/MotionBlur.js",
    "three/addons/tsl/display/ImportanceSampledEnvironment.js":
      prefix + "addons/tsl/display/ImportanceSampledEnvironment.js",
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
