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
    "three/addons/inspector/extensions/color-grading/ColorGrading.js":
      prefix + "addons/inspector/extensions/color-grading/ColorGrading.js",
    "three/addons/inspector/extensions/color-grading/ColorWheel.js":
      prefix + "addons/inspector/extensions/color-grading/ColorWheel.js",
    "three/addons/inspector/extensions/color-grading/CurveEditor.js":
      prefix + "addons/inspector/extensions/color-grading/CurveEditor.js",
    "three/addons/inspector/extensions/color-grading/LUT3DStyle.js":
      prefix + "addons/inspector/extensions/color-grading/LUT3DStyle.js",
    "three/addons/inspector/extensions/color-grading/LUTMath.js":
      prefix + "addons/inspector/extensions/color-grading/LUTMath.js",
    "three/addons/inspector/extensions/color-grading/modules/BrightnessModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/BrightnessModule.js",
    "three/addons/inspector/extensions/color-grading/modules/ColorWheelModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/ColorWheelModule.js",
    "three/addons/inspector/extensions/color-grading/modules/ContrastModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/ContrastModule.js",
    "three/addons/inspector/extensions/color-grading/modules/CurvesModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/CurvesModule.js",
    "three/addons/inspector/extensions/color-grading/modules/ExposureHueModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/ExposureHueModule.js",
    "three/addons/inspector/extensions/color-grading/modules/ExposureModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/ExposureModule.js",
    "three/addons/inspector/extensions/color-grading/modules/HueModule.js":
      prefix + "addons/inspector/extensions/color-grading/modules/HueModule.js",
    "three/addons/inspector/extensions/color-grading/modules/ImportedCubeModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/ImportedCubeModule.js",
    "three/addons/inspector/extensions/color-grading/modules/Module.js":
      prefix + "addons/inspector/extensions/color-grading/modules/Module.js",
    "three/addons/inspector/extensions/color-grading/modules/OutputModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/OutputModule.js",
    "three/addons/inspector/extensions/color-grading/modules/RendererModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/RendererModule.js",
    "three/addons/inspector/extensions/color-grading/modules/SatVibranceModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/SatVibranceModule.js",
    "three/addons/inspector/extensions/color-grading/modules/SaturationModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/SaturationModule.js",
    "three/addons/inspector/extensions/color-grading/modules/VibranceModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/VibranceModule.js",
    "three/addons/inspector/extensions/color-grading/modules/WhiteBalanceModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/WhiteBalanceModule.js",
    "three/addons/inspector/extensions/tsl-graph/TSLGraphEditor.js":
      prefix + "addons/inspector/extensions/tsl-graph/TSLGraphEditor.js",
    "three/addons/inspector/extensions/tsl-graph/TSLGraphLoader.js":
      prefix + "addons/inspector/extensions/tsl-graph/TSLGraphLoader.js",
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
