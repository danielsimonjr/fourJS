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
    "three/addons/loaders/materialx/MaterialXArchive.js":
      prefix + "addons/loaders/materialx/MaterialXArchive.js",
    "three/addons/loaders/materialx/MaterialXDocument.js":
      prefix + "addons/loaders/materialx/MaterialXDocument.js",
    "three/addons/loaders/materialx/MaterialXHextile.js":
      prefix + "addons/loaders/materialx/MaterialXHextile.js",
    "three/addons/loaders/materialx/MaterialXInterfaceValidation.js":
      prefix + "addons/loaders/materialx/MaterialXInterfaceValidation.js",
    "three/addons/loaders/materialx/MaterialXLog.js":
      prefix + "addons/loaders/materialx/MaterialXLog.js",
    "three/addons/loaders/materialx/MaterialXNodeDefs.js":
      prefix + "addons/loaders/materialx/MaterialXNodeDefs.js",
    "three/addons/loaders/materialx/MaterialXNodeInterfaceRegistry.js":
      prefix + "addons/loaders/materialx/MaterialXNodeInterfaceRegistry.js",
    "three/addons/loaders/materialx/MaterialXNodeLibrary.js":
      prefix + "addons/loaders/materialx/MaterialXNodeLibrary.js",
    "three/addons/loaders/materialx/MaterialXSurfaceMappings.js":
      prefix + "addons/loaders/materialx/MaterialXSurfaceMappings.js",
    "three/addons/loaders/materialx/MaterialXUtils.js":
      prefix + "addons/loaders/materialx/MaterialXUtils.js",
    "three/addons/loaders/materialx/compile/MaterialXCompileRegistry.js":
      prefix + "addons/loaders/materialx/compile/MaterialXCompileRegistry.js",
    "three/addons/loaders/materialx/parse/MaterialXParser.js":
      prefix + "addons/loaders/materialx/parse/MaterialXParser.js",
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
