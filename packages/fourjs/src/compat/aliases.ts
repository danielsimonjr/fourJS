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
    "three/addons/tsl/display/AfterImageNode.js":
      prefix + "addons/tsl/display/AfterImageNode.js",
    "three/addons/tsl/display/BilateralBlurNode.js":
      prefix + "addons/tsl/display/BilateralBlurNode.js",
    "three/addons/tsl/display/BloomNode.js":
      prefix + "addons/tsl/display/BloomNode.js",
    "three/addons/tsl/display/ChromaticAberrationNode.js":
      prefix + "addons/tsl/display/ChromaticAberrationNode.js",
    "three/addons/tsl/display/DenoiseNode.js":
      prefix + "addons/tsl/display/DenoiseNode.js",
    "three/addons/tsl/display/DepthOfFieldNode.js":
      prefix + "addons/tsl/display/DepthOfFieldNode.js",
    "three/addons/tsl/display/DotScreenNode.js":
      prefix + "addons/tsl/display/DotScreenNode.js",
    "three/addons/tsl/display/FilmNode.js":
      prefix + "addons/tsl/display/FilmNode.js",
    "three/addons/tsl/display/FXAANode.js":
      prefix + "addons/tsl/display/FXAANode.js",
    "three/addons/tsl/display/GaussianBlurNode.js":
      prefix + "addons/tsl/display/GaussianBlurNode.js",
    "three/addons/tsl/display/Lut3DNode.js":
      prefix + "addons/tsl/display/Lut3DNode.js",
    "three/addons/tsl/display/OutlineNode.js":
      prefix + "addons/tsl/display/OutlineNode.js",
    "three/addons/tsl/display/PixelationPassNode.js":
      prefix + "addons/tsl/display/PixelationPassNode.js",
    "three/addons/tsl/display/RGBShiftNode.js":
      prefix + "addons/tsl/display/RGBShiftNode.js",
    "three/addons/tsl/display/SharpenNode.js":
      prefix + "addons/tsl/display/SharpenNode.js",
    "three/addons/tsl/display/SobelOperatorNode.js":
      prefix + "addons/tsl/display/SobelOperatorNode.js",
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
