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
    "three/addons/csm/CSMShader.js": prefix + "addons/csm/CSMShader.js",
    "three/addons/shaders/ToonShader.js":
      prefix + "addons/shaders/ToonShader.js",
    "three/addons/shaders/SubsurfaceScatteringShader.js":
      prefix + "addons/shaders/SubsurfaceScatteringShader.js",
    "three/addons/shaders/VolumeShader.js":
      prefix + "addons/shaders/VolumeShader.js",
    "three/addons/shaders/WaterRefractionShader.js":
      prefix + "addons/shaders/WaterRefractionShader.js",
    "three/addons/shaders/BokehShader2.js":
      prefix + "addons/shaders/BokehShader2.js",
    "three/addons/shaders/DepthLimitedBlurShader.js":
      prefix + "addons/shaders/DepthLimitedBlurShader.js",
    "three/addons/shaders/GTAOShader.js":
      prefix + "addons/shaders/GTAOShader.js",
    "three/addons/shaders/PoissonDenoiseShader.js":
      prefix + "addons/shaders/PoissonDenoiseShader.js",
    "three/addons/shaders/SMAAShader.js":
      prefix + "addons/shaders/SMAAShader.js",
    "three/addons/shaders/SSAOShader.js":
      prefix + "addons/shaders/SSAOShader.js",
    "three/addons/shaders/SSRShader.js": prefix + "addons/shaders/SSRShader.js",
    "three/addons/postprocessing/ShaderPass.js":
      prefix + "addons/postprocessing/ShaderPass.js",
    "three/addons/shaders/ACESFilmicToneMappingShader.js":
      prefix + "addons/shaders/ACESFilmicToneMappingShader.js",
    "three/addons/shaders/BasicShader.js":
      prefix + "addons/shaders/BasicShader.js",
    "three/addons/shaders/BleachBypassShader.js":
      prefix + "addons/shaders/BleachBypassShader.js",
    "three/addons/shaders/BlendShader.js":
      prefix + "addons/shaders/BlendShader.js",
    "three/addons/shaders/BrightnessContrastShader.js":
      prefix + "addons/shaders/BrightnessContrastShader.js",
    "three/addons/shaders/ColorCorrectionShader.js":
      prefix + "addons/shaders/ColorCorrectionShader.js",
    "three/addons/shaders/ColorifyShader.js":
      prefix + "addons/shaders/ColorifyShader.js",
    "three/addons/shaders/ConvolutionShader.js":
      prefix + "addons/shaders/ConvolutionShader.js",
    "three/addons/shaders/CopyShader.js":
      prefix + "addons/shaders/CopyShader.js",
    "three/addons/shaders/DOFMipMapShader.js":
      prefix + "addons/shaders/DOFMipMapShader.js",
    "three/addons/shaders/ExposureShader.js":
      prefix + "addons/shaders/ExposureShader.js",
    "three/addons/shaders/FXAAShader.js":
      prefix + "addons/shaders/FXAAShader.js",
    "three/addons/shaders/FocusShader.js":
      prefix + "addons/shaders/FocusShader.js",
    "three/addons/shaders/FreiChenShader.js":
      prefix + "addons/shaders/FreiChenShader.js",
    "three/addons/shaders/GammaCorrectionShader.js":
      prefix + "addons/shaders/GammaCorrectionShader.js",
    "three/addons/shaders/HorizontalBlurShader.js":
      prefix + "addons/shaders/HorizontalBlurShader.js",
    "three/addons/shaders/HorizontalTiltShiftShader.js":
      prefix + "addons/shaders/HorizontalTiltShiftShader.js",
    "three/addons/shaders/HueSaturationShader.js":
      prefix + "addons/shaders/HueSaturationShader.js",
    "three/addons/shaders/KaleidoShader.js":
      prefix + "addons/shaders/KaleidoShader.js",
    "three/addons/shaders/LuminosityHighPassShader.js":
      prefix + "addons/shaders/LuminosityHighPassShader.js",
    "three/addons/shaders/LuminosityShader.js":
      prefix + "addons/shaders/LuminosityShader.js",
    "three/addons/shaders/MirrorShader.js":
      prefix + "addons/shaders/MirrorShader.js",
    "three/addons/shaders/NormalMapShader.js":
      prefix + "addons/shaders/NormalMapShader.js",
    "three/addons/shaders/OutputShader.js":
      prefix + "addons/shaders/OutputShader.js",
    "three/addons/shaders/RGBShiftShader.js":
      prefix + "addons/shaders/RGBShiftShader.js",
    "three/addons/shaders/SepiaShader.js":
      prefix + "addons/shaders/SepiaShader.js",
    "three/addons/shaders/SobelOperatorShader.js":
      prefix + "addons/shaders/SobelOperatorShader.js",
    "three/addons/shaders/TechnicolorShader.js":
      prefix + "addons/shaders/TechnicolorShader.js",
    "three/addons/shaders/TriangleBlurShader.js":
      prefix + "addons/shaders/TriangleBlurShader.js",
    "three/addons/shaders/UnpackDepthRGBAShader.js":
      prefix + "addons/shaders/UnpackDepthRGBAShader.js",
    "three/addons/shaders/VerticalBlurShader.js":
      prefix + "addons/shaders/VerticalBlurShader.js",
    "three/addons/shaders/VerticalTiltShiftShader.js":
      prefix + "addons/shaders/VerticalTiltShiftShader.js",
    "three/addons/shaders/VignetteShader.js":
      prefix + "addons/shaders/VignetteShader.js",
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
