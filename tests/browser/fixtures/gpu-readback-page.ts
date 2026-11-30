import {
  probeGeneratedForest,
  probeCityProxy,
} from "./generated-scenes-page.js";
import { probeHtmlTexture } from "./html-texture-page.js";
import { probeStereoDisplay } from "./stereo-display-page.js";
import { pointCloudProbe } from "./point-cloud-page.js";
import { probeFacePicking } from "./face-picking-page.js";
import { probeReversedDepth } from "./reversed-depth-page.js";
import { instantiateMaterialXSurface } from "fourJS";
import { createMaterialXLoader } from "@fourjs/assets";
import { probeBatchedMesh } from "./batched-mesh-page.js";
import { probeColladaOptics } from "./collada-optics-page.js";
import { probeUltraHdr } from "./ultra-hdr-page.js";
import { probeDiffuseRoughness } from "./diffuse-roughness-page.js";
import { probeKmzMorph } from "./kmz-morph-page.js";
import { probeGaussianSplats } from "./gaussian-page.js";
import { probeWorldClipping } from "./world-clipping-page.js";
import { probeWideLines, probeWorldLines } from "./wide-line-page.js";
import { probeAmbientOcclusion } from "./ambient-occlusion-page.js";
import { probeIesLight } from "./ies-light-page.js";
import { probeRectAreaLight } from "./rect-area-light-page.js";
import { probeBoundsVisibility } from "./bounds-visibility-page.js";
import {
  probeDepthFunctions,
  probeGlDepthPrecision,
} from "./depth-functions-page.js";
import { probeDepthOfField } from "./depth-of-field-page.js";
import { probeFxaa } from "./fxaa-page.js";
import { probeSpecular } from "./specular-page.js";
import { probeVolume } from "./volume-page.js";
import { probeDiffuseTransmission } from "./diffuse-transmission-page.js";
import { probeNamedAttributes } from "./named-attributes-page.js";
import { probeBinaryMath } from "./shader-binary-math-page.js";
import { probeMatcap } from "./matcap-page.js";
import { probeTransmission } from "./transmission-page.js";
import { probeSheen } from "./sheen-page.js";
import { probeClearcoat } from "./clearcoat-page.js";
import { probeIridescence } from "./iridescence-page.js";
import { probeAnisotropy } from "./anisotropy-page.js";
import { probeNormalFrames } from "./normal-frames-page.js";
import { probeInstancedGltf } from "./instanced-gltf-page.js";
import { probeMeshoptGltf } from "./meshopt-gltf-page.js";
import { probeQuantizedGltf } from "./quantized-gltf-page.js";
import { probeMixedThreeScene } from "./three-mixed-scene-page.js";
import { probeThreeObjectRigs } from "./three-object-rigs-page.js";
import { probeSkinnedGltf } from "./skinned-gltf-page.js";
import { probeColladaSkin } from "./collada-skin-page.js";
import { probeUsdScene } from "./usd-scene-page.js";
import { probeVarianceShadow } from "./variance-shadow-page.js";
import { probeMotionBlur } from "./motion-blur-page.js";
import { probeAfterimage } from "./afterimage-page.js";
import { probeMotionVectors } from "./motion-vector-page.js";
import { probeTemporalAA } from "./temporal-aa-page.js";
import { probeShadowReceiver } from "./shadow-receiver-page.js";
import { probeGpuSorts } from "./gpu-sort-page.js";
import { probeIndirectDraws } from "./indirect-page.js";
import { probeMeshletDraws } from "./meshlet-page.js";
import { probeMeshletDepth } from "./meshlet-depth-page.js";
import { probeVisibilityMaterials } from "./visibility-page.js";
import { probeVisibilityStandard } from "./visibility-standard-page.js";
import { planarShadowProbe } from "./planar-shadow-page.js";
import { probeAlphaCutoff } from "./alpha-cutoff-page.js";
import { probeXrFramebuffer } from "./webxr-page.js";
import {
  probeHdrOutput,
  probeBloom,
  probeColorLut,
} from "./hdr-output-page.js";
import {
  probeGltfMissingNormals,
  probeGltfBasicPrimitives,
} from "./gltf-basic-primitives.mjs";
import { probePointLists } from "./point-list-page.js";
import { hullOutlineProbe } from "./hull-outline-page.js";
import { probeReflectionCamera } from "./reflection-camera-page.js";
import { probeStereoCamera } from "./stereo-camera-page.js";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  CanvasTexture,
  Texture,
  GpuReadbackSource,
  RenderTarget,
  Renderable,
  type Renderer,
} from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

declare global {
  interface Window {
    fourKmzMorph?: typeof probeKmzMorph;
    fourGaussianProbe?: typeof probeGaussianSplats;
    fourFxaaProbe?: typeof probeFxaa;
    fourSpecularProbe?: typeof probeSpecular;
    fourSheenProbe?: typeof probeSheen;
    fourVolumeProbe?: typeof probeVolume;
    fourDiffuseRoughnessProbe?: typeof probeDiffuseRoughness;
    fourDiffuseTransmissionProbe?: typeof probeDiffuseTransmission;
    fourHTMLTextureProbe?: typeof probeHtmlTexture;
    fourNamedAttributesProbe?: typeof probeNamedAttributes;
    fourBinaryMathProbe?: typeof probeBinaryMath;
    fourMatcapProbe?: typeof probeMatcap;
    fourTransmissionProbe?: typeof probeTransmission;
    fourClearcoatProbe?: typeof probeClearcoat;
    fourIridescenceProbe?: typeof probeIridescence;
    fourAnisotropyProbe?: typeof probeAnisotropy;
    fourNormalFramesProbe?: typeof probeNormalFrames;
    fourColladaSkinProbe?: typeof probeColladaSkin;
    fourUsdSceneProbe?: typeof probeUsdScene;
    fourMixedThreeScene?: typeof probeMixedThreeScene;
    fourThreeObjectRigs?: typeof probeThreeObjectRigs;
    fourSkinnedGltfProbe?: typeof probeSkinnedGltf;
    fourBatchedMeshProbe?: typeof probeBatchedMesh;
    fourInstancedGltfProbe?: typeof probeInstancedGltf;
    fourQuantizedGltfProbe?: typeof probeQuantizedGltf;
    fourMeshoptGltfProbe?: typeof probeMeshoptGltf;
    fourPlanarShadow?: typeof planarShadowProbe;
    fourAlphaCutoffProbe?: typeof probeAlphaCutoff;
    fourXrFramebufferProbe?: typeof probeXrFramebuffer;
    fourWorldLinesProbe?: typeof probeWorldLines;
    fourWideLinesProbe?: typeof probeWideLines;
    fourUltraHdrProbe?: typeof probeUltraHdr;
    fourHdrOutputProbe?: typeof probeHdrOutput;
    fourHullOutline?: typeof hullOutlineProbe;
    fourReflectionCameraProbe?: typeof probeReflectionCamera;
    fourColorLutProbe?: typeof probeColorLut;
    fourVarianceShadowProbe?: typeof probeVarianceShadow;
    fourMotionBlurProbe?: typeof probeMotionBlur;
    fourAfterimageProbe?: typeof probeAfterimage;
    fourMotionVectors?: typeof probeMotionVectors;
    fourTemporalAAProbe?: typeof probeTemporalAA;
    fourShadowReceiverProbe?: typeof probeShadowReceiver;
    fourReversedDepth?: typeof probeReversedDepth;
    fourPointCloud?: typeof pointCloudProbe;
    fourFacePicking?: typeof probeFacePicking;
    fourGlDepthPrecision?: typeof probeGlDepthPrecision;
    fourDepthFunctions?: typeof probeDepthFunctions;
    fourWorldClippingProbe?: typeof probeWorldClipping;
    fourStereoDisplay?: typeof probeStereoDisplay;
    fourAmbientOcclusionProbe?: typeof probeAmbientOcclusion;
    fourIesLightProbe?: typeof probeIesLight;
    fourRectAreaLightProbe?: typeof probeRectAreaLight;
    fourBoundsVisibilityProbe?: typeof probeBoundsVisibility;
    fourCityProxy?: typeof probeCityProxy;
    fourGpuSortProbe?: typeof probeGpuSorts;
    fourGeneratedForest?: typeof probeGeneratedForest;
    fourIndirectProbe?: typeof probeIndirectDraws;
    fourMeshletProbe?: typeof probeMeshletDraws;
    fourMeshletDepthProbe?: typeof probeMeshletDepth;
    fourVisibilityProbe?: typeof probeVisibilityMaterials;
    fourVisibilityStandardProbe?: typeof probeVisibilityStandard;
    fourDepthOfFieldProbe?: typeof probeDepthOfField;
    fourBloomProbe?: typeof probeBloom;
    fourGltfFlatNormalProbe?: typeof probeGltfMissingNormals;
    fourGltfBasicPrimitiveProbe?: typeof probeGltfBasicPrimitives;
    fourPointListProbe?: typeof probePointLists;
    fourUnlitBlendProbe?: typeof probeUnlitBlend;
    fourReadbackProbe?: (
      backend: "webgl" | "webgpu",
    ) => Promise<{ snapshot: number[]; sampled: number[]; wrapped: number[] }>;
  }
}
window.fourKmzMorph = probeKmzMorph;
window.fourGaussianProbe = probeGaussianSplats;
window.fourFxaaProbe = probeFxaa;
window.fourSpecularProbe = probeSpecular;
window.fourSheenProbe = probeSheen;
window.fourVolumeProbe = probeVolume;
window.fourDiffuseTransmissionProbe = probeDiffuseTransmission;
window.fourHTMLTextureProbe = probeHtmlTexture;
window.fourNamedAttributesProbe = probeNamedAttributes;
window.fourBinaryMathProbe = probeBinaryMath;
window.fourMatcapProbe = probeMatcap;
window.fourTransmissionProbe = probeTransmission;
window.fourClearcoatProbe = probeClearcoat;
window.fourIridescenceProbe = probeIridescence;
window.fourAnisotropyProbe = probeAnisotropy;
window.fourNormalFramesProbe = probeNormalFrames;
window.fourColladaSkinProbe = probeColladaSkin;
window.fourUsdSceneProbe = probeUsdScene;
window.fourMixedThreeScene = probeMixedThreeScene;
window.fourThreeObjectRigs = probeThreeObjectRigs;
window.fourSkinnedGltfProbe = probeSkinnedGltf;
window.fourInstancedGltfProbe = probeInstancedGltf;
window.fourQuantizedGltfProbe = probeQuantizedGltf;
window.fourMeshoptGltfProbe = probeMeshoptGltf;
window.fourPlanarShadow = planarShadowProbe;
window.fourAlphaCutoffProbe = probeAlphaCutoff;
window.fourXrFramebufferProbe = probeXrFramebuffer;
window.fourWorldLinesProbe = probeWorldLines;
window.fourWideLinesProbe = probeWideLines;
window.fourHdrOutputProbe = probeHdrOutput;
window.fourHullOutline = hullOutlineProbe;
window.fourReflectionCameraProbe = probeReflectionCamera;
window.fourColorLutProbe = probeColorLut;
window.fourVarianceShadowProbe = probeVarianceShadow;
window.fourMotionBlurProbe = probeMotionBlur;
window.fourAfterimageProbe = probeAfterimage;
window.fourMotionVectors = probeMotionVectors;
window.fourTemporalAAProbe = probeTemporalAA;
window.fourShadowReceiverProbe = probeShadowReceiver;
window.fourReversedDepth = probeReversedDepth;
window.fourPointCloud = pointCloudProbe;
window.fourFacePicking = probeFacePicking;
window.fourGlDepthPrecision = probeGlDepthPrecision;
window.fourDepthFunctions = probeDepthFunctions;
window.fourWorldClippingProbe = probeWorldClipping;
window.fourStereoDisplay = probeStereoDisplay;
window.fourAmbientOcclusionProbe = probeAmbientOcclusion;
window.fourIesLightProbe = probeIesLight;
window.fourRectAreaLightProbe = probeRectAreaLight;
window.fourBoundsVisibilityProbe = probeBoundsVisibility;
window.fourGpuSortProbe = probeGpuSorts;
window.fourIndirectProbe = probeIndirectDraws;
window.fourMeshletProbe = probeMeshletDraws;
window.fourMeshletDepthProbe = probeMeshletDepth;
window.fourVisibilityProbe = probeVisibilityMaterials;
window.fourVisibilityStandardProbe = probeVisibilityStandard;
window.fourDepthOfFieldProbe = probeDepthOfField;
window.fourBloomProbe = probeBloom;
window.fourGltfFlatNormalProbe = probeGltfMissingNormals;
window.fourGltfBasicPrimitiveProbe = probeGltfBasicPrimitives;
window.fourPointListProbe = probePointLists;
window.fourReadbackProbe = async (backend) => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  const renderer: Renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const target = new RenderTarget({ width: 16, height: 16 });
  const output = new RenderTarget({ width: 16, height: 16 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.transform.position.z = 2;
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [1, 0, 0, 1] as [number, number, number, number],
  };
  const empty = new Scene();
  renderer.render(empty, [view], undefined, target);
  const source = new GpuReadbackSource(target);
  const texture = new CanvasTexture(source);
  await source.refresh(renderer);
  texture.invalidate();
  texture.update();
  const snapshot = Array.from(texture.data!);
  const scene = new Scene(),
    geometry = planeGeometry({ width: 2, height: 2 });
  const material = new UnlitMaterial({ map: texture, color: [1, 1, 1, 1] });
  scene.add(new Renderable(geometry, material));
  resolveWorldTransforms(scene);
  renderer.render(
    scene,
    [{ ...view, clearColor: [0, 0, 1, 1] }],
    undefined,
    output,
  );
  const sampled = Array.from(
    new Uint8Array(await renderer.readPixels!(output)),
  );
  // Outside both axes, repeating S samples the left column and clamping T samples the top row.
  const axes = new Texture({
    width: 2,
    height: 2,
    data: Uint8Array.of(
      255,
      0,
      0,
      255,
      0,
      255,
      0,
      255,
      0,
      0,
      255,
      255,
      255,
      255,
      0,
      255,
    ),
    filter: "nearest",
    wrapS: "repeat",
    wrapT: "clamp-to-edge",
  });
  material.map = axes;
  geometry.uvs!.fill(1.25);
  geometry.markDirty();
  renderer.render(scene, [view], undefined, output);
  const wrapped = Array.from(
    new Uint8Array(await renderer.readPixels!(output)).subarray(0, 4),
  );
  axes.dispose();
  texture.dispose();
  source.dispose();
  geometry.dispose();
  material.dispose();
  target.dispose();
  output.dispose();
  renderer.dispose();
  return { snapshot, sampled, wrapped };
};
/** Reads successive opaque and explicitly blended draws of the same half-alpha mesh. */
async function probeUnlitBlend(backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 4;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const target = new RenderTarget({ width: 4, height: 4 });
  const geometry = planeGeometry({ width: 2, height: 2 });
  const material = new UnlitMaterial({ color: [1, 0, 0, 0.5] });
  try {
    const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    });
    camera.transform.position.z = 2;
    camera.updateProjectionMatrix();
    const scene = new Scene();
    const plane = new Renderable(geometry, material);
    scene.add(camera, plane);
    resolveWorldTransforms(scene);
    const view = {
      ...createFullscreenViewport(camera),
      clearColor: [0, 0, 1, 1] as [number, number, number, number],
    };
    const draw = async () => {
      renderer.render(scene, [view], undefined, target);
      return Array.from(
        new Uint8Array(await renderer.readPixels(target)).slice(0, 4),
      );
    };
    const opaque = await draw();
    material.transparent = true;
    const blended = await draw();
    material.blendMode = "premultiplied";
    const premultiplied = await draw();
    material.transparent = false;
    const restored = await draw();
    scene.remove(plane);
    const xml =
      '<materialx><surface_unlit name="lamp"><input name="emission_color" value=".25,.5,.75"/><input name="emission" value="2"/><input name="opacity" value=".5"/><input name="transmission" value=".75"/><input name="transmission_color" value="1,0,0"/></surface_unlit><surfacematerial name="mat"><input name="surfaceshader" nodename="lamp"/></surfacematerial></materialx>';
    const {
      materials: [surface],
    } = await createMaterialXLoader().load(new Response(xml), "lamp.mtlx");
    const unlit = instantiateMaterialXSurface(surface);
    try {
      scene.add(new Renderable(geometry, unlit));
      resolveWorldTransforms(scene);
      view.clearColor = [0.125, 0.25, 0.125, 0.5];
      return {
        opaque,
        blended,
        premultiplied,
        restored,
        materialX: await draw(),
      };
    } finally {
      unlit.dispose();
    }
  } finally {
    material.dispose();
    geometry.dispose();
    target.dispose();
    renderer.dispose();
  }
}
window.fourUnlitBlendProbe = probeUnlitBlend;
document.body.dataset["readbackReady"] = "1";

declare global {
  interface Window {
    fourGaussianProbe?: typeof probeGaussianSplats;
    fourStereoCameraProbe?: typeof probeStereoCamera;
  }
}
window.fourStereoCameraProbe = probeStereoCamera;

window.fourDiffuseRoughnessProbe = probeDiffuseRoughness;

window.fourUltraHdrProbe = probeUltraHdr;

declare global {
  interface Window {
    fourColladaOpticsProbe?: typeof probeColladaOptics;
  }
}
window.fourColladaOpticsProbe = probeColladaOptics;

window.fourBatchedMeshProbe = probeBatchedMesh;

window.fourGeneratedForest = probeGeneratedForest;

window.fourCityProxy = probeCityProxy;
