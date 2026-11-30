import { createSubsurfaceMaterial } from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  Scene,
  PerspectiveCamera,
  OrthographicCamera,
  DirectionalLight,
  PointLight,
  SpotLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import * as T from "three";
import { SubsurfaceScatteringShader as S } from "three/addons/shaders/SubsurfaceScatteringShader.js";

async function probe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  r.resize(32, 32);
  const ref = new T.WebGLRenderer(),
    rt = new T.WebGLRenderTarget(32, 32);
  ref.setSize(32, 32);
  ref.setRenderTarget(rt);
  const target = new RenderTarget({ width: 32, height: 32 });
  const scene = new Scene(),
    rs = new T.Scene(),
    c = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      near: 0.1,
      far: 20,
      aspect: 1,
    }),
    rc = new T.PerspectiveCamera(60, 1, 0.1, 20);
  c.position.set(0, 0, 3);
  rc.position.set(0, 0, 3);
  const px = new Uint8Array([48, 255, 17, 255, 204, 0, 255, 255]);
  const texture = new Texture({
      width: 2,
      height: 1,
      data: px,
      role: "data",
      filter: "nearest",
    }),
    ttex = new T.DataTexture(px, 2, 1);
  ttex.needsUpdate = true;
  const mat = createSubsurfaceMaterial({
    thicknessMap: texture,
    color: [0.22, 0.35, 0.5],
    specular: [0.1, 0.07, 0.02],
    shininess: 12,
    thicknessColor: [1, 0.35, 0.1],
    thicknessAmbient: 0.03,
    thicknessScale: 5,
  });
  const uniforms = T.UniformsUtils.clone(S.uniforms);
  uniforms.diffuse.value.setRGB(0.22, 0.35, 0.5);
  uniforms.specular.value.setRGB(0.1, 0.07, 0.02);
  uniforms.shininess.value = 12;
  uniforms.thicknessMap.value = ttex;
  uniforms.thicknessColor.value.setRGB(1, 0.35, 0.1);
  uniforms.thicknessAmbient.value = 0.03;
  uniforms.thicknessScale.value = 5;
  const rm = new T.ShaderMaterial({
    vertexShader: S.vertexShader,
    fragmentShader: S.fragmentShader,
    uniforms,
    lights: true,
  });
  const geom = planeGeometry({ width: 2, height: 2 }),
    rg = new T.PlaneGeometry(2, 2),
    mesh = new Mesh(geom, mat),
    refMesh = new T.Mesh(rg, rm);
  scene.add(mesh);
  rs.add(refMesh);
  const results = [];
  try {
    const ortho = new OrthographicCamera({
      left: -1.8,
      right: 1.8,
      top: 1.8,
      bottom: -1.8,
      near: 0.1,
      far: 20,
    });
    const ro = new T.OrthographicCamera(-1.8, 1.8, 1.8, -1.8, 0.1, 20);
    ortho.position.set(0, 0, 3);
    ro.position.set(0, 0, 3);
    for (const kind of [
      "back",
      "front",
      "point",
      "spot",
      "dark",
      "transformed",
      "orthographic",
    ] as const) {
      if (kind === "transformed" || kind === "orthographic") {
        mesh.scale.set(1.4, 0.85, 1.8);
        refMesh.scale.set(1.4, 0.85, 1.8);
        mesh.rotation.set(0, Math.sin(0.13), 0, Math.cos(0.13));
        refMesh.quaternion.set(0, Math.sin(0.13), 0, Math.cos(0.13));
        mesh.position.set(0.1, 0, 0);
        refMesh.position.set(0.1, 0, 0);
      }
      const light =
        kind === "point"
          ? new PointLight({ intensity: 2, range: 3 })
          : kind === "spot"
            ? new SpotLight({
                intensity: 2,
                outerConeAngle: 0.42,
                innerConeAngle: 0.18,
              })
            : new DirectionalLight({ intensity: kind === "dark" ? 0 : 1 });
      const tLight =
        kind === "point"
          ? new T.PointLight(0xffffff, 2, 3)
          : kind === "spot"
            ? new T.SpotLight(0xffffff, 2, 0, 0.42, 1 - 0.18 / 0.42)
            : new T.DirectionalLight(0xffffff, kind === "dark" ? 0 : 1);
      light.position.set(0, 0, kind === "front" ? 2 : -2);
      tLight.position.set(0, 0, kind === "front" ? 2 : -2);
      if (kind !== "front") light.rotation.set(0, 1, 0, 0);
      scene.add(light);
      rs.add(tLight);
      resolveWorldTransforms(scene);
      r.render(
        scene,
        [createFullscreenViewport(kind === "orthographic" ? ortho : c)],
        undefined,
        target,
      );
      ref.render(rs, kind === "orthographic" ? ro : rc);
      const pixels = new Uint8Array(await r.readPixels(target)),
        oracle = new Uint8Array(4096);
      ref.readRenderTargetPixels(rt, 0, 0, 32, 32, oracle);
      const samples = [11, 20].map((x) =>
        Array.from(pixels.slice((16 * 32 + x) * 4, (16 * 32 + x) * 4 + 3)),
      );
      let error = 0;
      for (let y = 10; y <= 21; y++)
        for (let x = 10; x <= 21; x++)
          for (let channel = 0; channel < 3; channel++) {
            const i = (y * 32 + x) * 4 + channel;
            error = Math.max(error, Math.abs(pixels[i] - oracle[i]));
          }
      results.push({ kind, error, samples });
      scene.remove(light);
      rs.remove(tLight);
    }
    return results;
  } finally {
    r.dispose();
    ref.dispose();
    target.dispose();
    rt.dispose();
    geom.dispose();
    rg.dispose();
    mat.dispose();
    rm.dispose();
    texture.dispose();
    ttex.dispose();
  }
}
declare global {
  interface Window {
    subsurfaceProbe: typeof probe;
  }
}
window.subsurfaceProbe = probe;
document.body.dataset["subsurface"] = "ready";
