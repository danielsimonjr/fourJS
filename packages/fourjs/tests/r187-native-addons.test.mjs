import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const ledger = new URL("../../../docs/R187-NATIVE-ADDONS.md", import.meta.url);
const text = readFileSync(ledger, "utf8");
/** Files under `examples/jsm` in the three 0.187.0 package. */
const MODULES = {
  Objects: [
    "GaussianSplat.js",
    "GroundedSkybox.js",
    "Lensflare.js",
    "LensflareMesh.js",
    "MarchingCubes.js",
    "Reflector.js",
    "ReflectorForSSRPass.js",
    "Refractor.js",
    "ShadowMesh.js",
    "Sky.js",
    "SkyMesh.js",
    "Water.js",
    "Water2.js",
    "Water2Mesh.js",
    "WaterMesh.js",
  ],
  Physics: ["AmmoPhysics.js", "JoltPhysics.js", "RapierPhysics.js"],
  Utils: [
    "BufferGeometryUtils.js",
    "CameraUtils.js",
    "ColorUtils.js",
    "GaussianSplatUtils.js",
    "GeometryCompressionUtils.js",
    "GeometryUtils.js",
    "LDrawUtils.js",
    "MeshletGeometryUtils.js",
    "SceneOptimizer.js",
    "SceneUtils.js",
    "ShadowMapViewer.js",
    "ShadowMapViewerGPU.js",
    "SkeletonUtils.js",
    "SortUtils.js",
    "UVsDebug.js",
    "WebGLTextureUtils.js",
    "WebGPUTextureUtils.js",
    "WorkerPool.js",
    "unwrapUVs.js",
  ],
  WebXR: [
    "ARButton.js",
    "OculusHandModel.js",
    "OculusHandPointerModel.js",
    "Text2D.js",
    "VRButton.js",
    "WebGLXRFallback.js",
    "XRButton.js",
    "XRControllerModelFactory.js",
    "XREstimatedLight.js",
    "XRHandMeshModel.js",
    "XRHandModelFactory.js",
    "XRHandPrimitiveModel.js",
    "XRPlanes.js",
  ],
};
it.each(Object.entries(MODULES))(
  "accounts for every r187 %s module exactly once",
  (family, modules) => {
    const section = text.split("## " + family + "\n")[1].split("\n## ")[0];
    const listed = [...section.matchAll(/^\| ([^|]+?\.js)\s*\|/gm)]
      .flatMap((match) => match[1].split(", "))
      .sort();
    expect(listed).toEqual(modules);
  },
);

it("keeps local evidence links resolvable", () => {
  const links = Array.from(text.matchAll(/\]\(([^)]+)\)/g), (m) => m[1]).filter(
    (link) => !link.startsWith("https://"),
  );
  expect(links.length).toBeGreaterThan(20);
  expect(links.filter((link) => !existsSync(new URL(link, ledger)))).toEqual(
    [],
  );
});
