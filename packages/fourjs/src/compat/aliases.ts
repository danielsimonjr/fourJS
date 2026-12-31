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
    "three/addons/inspector/Extension.js":
      prefix + "addons/inspector/Extension.js",
    "three/addons/inspector/Inspector.js":
      prefix + "addons/inspector/Inspector.js",
    "three/addons/inspector/RendererInspector.js":
      prefix + "addons/inspector/RendererInspector.js",
    "three/addons/inspector/Storage.js": prefix + "addons/inspector/Storage.js",
    "three/addons/inspector/tabs/Console.js":
      prefix + "addons/inspector/tabs/Console.js",
    "three/addons/inspector/tabs/Memory.js":
      prefix + "addons/inspector/tabs/Memory.js",
    "three/addons/inspector/tabs/Parameters.js":
      prefix + "addons/inspector/tabs/Parameters.js",
    "three/addons/inspector/tabs/Performance.js":
      prefix + "addons/inspector/tabs/Performance.js",
    "three/addons/inspector/tabs/Settings.js":
      prefix + "addons/inspector/tabs/Settings.js",
    "three/addons/inspector/tabs/Timeline.js":
      prefix + "addons/inspector/tabs/Timeline.js",
    "three/addons/inspector/tabs/Viewer.js":
      prefix + "addons/inspector/tabs/Viewer.js",
    "three/addons/inspector/ui/Graph.js":
      prefix + "addons/inspector/ui/Graph.js",
    "three/addons/inspector/ui/Item.js": prefix + "addons/inspector/ui/Item.js",
    "three/addons/inspector/ui/List.js": prefix + "addons/inspector/ui/List.js",
    "three/addons/inspector/ui/Profiler.js":
      prefix + "addons/inspector/ui/Profiler.js",
    "three/addons/inspector/ui/Style.js":
      prefix + "addons/inspector/ui/Style.js",
    "three/addons/inspector/ui/Tab.js": prefix + "addons/inspector/ui/Tab.js",
    "three/addons/inspector/ui/Values.js":
      prefix + "addons/inspector/ui/Values.js",
    "three/addons/inspector/ui/utils.js":
      prefix + "addons/inspector/ui/utils.js",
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
