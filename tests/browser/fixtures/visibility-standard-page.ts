import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  DirectionalLight,
  OrthographicCamera,
  PointLight,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { WebgpuVisibilityPass } from "fourJS";

/** Compares direct metallic-roughness shading and alpha-tested occlusion with the native forward renderer. */
export async function probeVisibilityStandard() {
  const canvas = document.createElement("canvas");
  canvas.width = 40;
  canvas.height = 24;
  const r = new WebgpuRenderer();
  await r.initialize({ canvas });
  r.resize(40, 24);
  const target = new RenderTarget({ width: 40, height: 24 }),
    pass = new WebgpuVisibilityPass(r);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 5,
  });
  camera.position.set(0, 0, 2);
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const view = {
      ...createFullscreenViewport(camera),
      clearColor: [0, 0, 0, 1] as [number, number, number, number],
    },
    scene = new Scene();
  const g = planeGeometry({ width: 2, height: 2 });
  g.uvs1 = g.uvs!.map((v, i) => (i % 2 ? v : 1 - v));
  const mask = new Texture({
    width: 2,
    height: 1,
    data: Uint8Array.of(200, 100, 50, 0, 142, 155, 80, 255),
    filter: "nearest",
    role: "data",
  });
  const mr = new Texture({
    width: 2,
    height: 1,
    data: Uint8Array.of(0, 40, 200, 255, 0, 220, 25, 255),
    filter: "nearest",
    role: "data",
  });
  const detail = new Texture({
    width: 2,
    height: 1,
    data: Uint8Array.of(115, 190, 230, 255, 204, 110, 220, 255),
    filter: "nearest",
    role: "data",
  });
  scene.ambientLight.splice(0, 3, 0.2, 0.2, 0.3);
  const mat = new StandardMaterial({
    baseColor: [0.6, 0.4, 0.8, 1],
    metalness: 0.6,
    roughness: 0.7,
    emissive: [0.02, 0.015, 0.01],
    clearcoat: 0.3,
    clearcoatRoughness: 0.6,
    specularIntensity: 0.75,
    specularColor: [0.5, 0.8, 0.7],
    ior: 1.7,
    sheenColor: [0.2, 0.1, 0.15],
    sheenRoughness: 0.5,
  });
  const under = new UnlitMaterial({ color: [0, 0, 1, 1] }),
    front = new Mesh(g, mat),
    back = new Mesh(g, under);
  back.position.set(0, 0, -0.25);
  const sun = new DirectionalLight({ intensity: 0.7 }),
    bulb = new PointLight({ intensity: 0.6 });
  sun.position.set(0, 1, 2);
  bulb.position.set(1, 0.5, 1);
  scene.add(front, back, sun, bulb);
  const frames = [];
  try {
    for (let i = 0; i < 9; i++) {
      if (i === 1) mat.metalRoughnessMap = mr;
      if (i === 2) {
        mat.map = mask;
        mat.alphaCutoff = 0.6;
        mat.setTextureTransform("metalRoughnessMap", { texCoord: 1 });
      }
      if (i === 3) mat.setTextureTransform("map", { texCoord: 1 });
      if (i === 4) mat.unlit = true;
      if (i === 5) {
        mat.unlit = false;
        mat.normalMap = detail;
        mat.emissiveMap = detail;
        mat.occlusionMap = detail;
        mat.normalScale = 0.75;
        mat.normalScaleY = -0.35;
        mat.occlusionStrength = 0.6;
        mat.setTextureTransform("normalMap", { texCoord: 1 });
      }
      if (i === 6) {
        g.tangents = Float32Array.from({ length: g.vertexCount * 4 }, (_, j) =>
          j % 4 === 0 || j % 4 === 3 ? 1 : 0,
        );
        mat.normalMapFlipY = true;
      }

      if (i === 7) {
        mat.specularColorMap = detail;
        mat.specularIntensityMap = mask;
        mat.clearcoatMap = detail;
        mat.clearcoatNormalMap = detail;
        mat.clearcoatNormalScaleY = 0;
        mat.clearcoatRoughnessMap = mr;
        mat.sheenColorMap = detail;
        mat.sheenRoughnessMap = mask;
      }
      if (i === 8) {
        mat.diffuseRoughness = 0.8;
        mat.diffuseRoughnessMap = detail;
      }
      resolveWorldTransforms(scene);
      r.render(scene, [view], undefined, target);
      const forward = new Uint8Array(await r.readPixels(target));
      pass.render(target, camera, [{ source: back }, { source: front }]);
      const resolved = new Uint8Array(await r.readPixels(target));
      let max = 0;
      for (let j = 0; j < forward.length; j++)
        max = Math.max(max, Math.abs(forward[j] - resolved[j]));
      frames.push({
        max,
        pixels: [8, 32].map((x) =>
          Array.from(
            resolved.subarray((12 * 40 + x) * 4, (12 * 40 + x) * 4 + 3),
          ),
        ),
      });
    }
    return frames;
  } finally {
    pass.dispose();
    target.dispose();
    g.dispose();
    mat.dispose();
    under.dispose();
    mask.dispose();
    mr.dispose();
    detail.dispose();
    r.dispose();
  }
}
