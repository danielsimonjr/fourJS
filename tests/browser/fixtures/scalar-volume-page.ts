import * as T from "three";
import { VolumeRenderShader1 } from "three/addons/shaders/VolumeShader.js";
import { Matrix4, Vector3 } from "@fourjs/math";
import { Texture, RenderTarget, type ScalarVolume } from "@fourjs/render";
import { WebglRenderer, WebglScalarVolumePass } from "@fourjs/render-webgl";
import { WebgpuRenderer, WebgpuScalarVolumePass } from "@fourjs/render-webgpu";
import { OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";

/** Compares every projected pixel of an asymmetric scalar field with the stock r187 volume shader. */
async function probe(gpu: boolean) {
  const size = 16,
    w = 34,
    h = 32,
    voxels = new Uint8Array(size ** 3);
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const r = Math.hypot((x - 7) / 6, (y - 8) / 5, (z - 6) / 4);
        voxels[x + size * (y + size * z)] = Math.round(
          255 * Math.max(0, 1 - r),
        );
      }
  const lut = Uint8Array.of(
    0,
    0,
    0,
    0,
    44,
    17,
    132,
    255,
    230,
    96,
    42,
    255,
    255,
    240,
    90,
    255,
  );
  const data = new Texture({
    dimension: "3d",
    width: size,
    height: size,
    depth: size,
    format: "r8unorm",
    filter: "linear",
    data: voxels,
  });
  const colorMap = new Texture({
    width: 4,
    height: 1,
    data: lut,
    filter: "linear",
  });
  const volume: ScalarVolume = {
    data,
    colorMap,
    mode: "mip",
    colorLimits: [0.1, 0.8],
    threshold: 0.37,
    matrixWorld: new Matrix4().makeTranslation(-7.5, -7.5, -7.5),
  };
  const target = new RenderTarget({ width: w, height: h });
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const pass = gpu ? new WebgpuScalarVolumePass() : new WebglScalarVolumePass();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGLRenderer({ alpha: true, antialias: false }),
    rt = new T.WebGLRenderTarget(w, h);
  ref.setClearColor(0, 0);
  ref.setRenderTarget(rt);
  const texture = new T.Data3DTexture(voxels, size, size, size);
  texture.format = T.RedFormat;
  texture.minFilter = texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  const colors = new T.DataTexture(lut, 4, 1);
  colors.minFilter = colors.magFilter = T.LinearFilter;
  colors.needsUpdate = true;
  const uniforms = {
    u_size: { value: new T.Vector3(size, size, size) },
    u_data: { value: texture },
    u_cmdata: { value: colors },
    u_clim: { value: new T.Vector2(0.1, 0.8) },
    u_renderstyle: { value: 0 },
    u_renderthreshold: { value: 0.5 },
  };
  const material = new T.ShaderMaterial({
    ...VolumeRenderShader1,
    uniforms,
    side: T.BackSide,
  });
  const geo = new T.BoxGeometry(size, size, size).translate(7.5, 7.5, 7.5),
    mesh = new T.Mesh(geo, material);
  mesh.position.set(-7.5, -7.5, -7.5);
  const scene = new T.Scene().add(mesh),
    out = [];
  try {
    for (const perspective of [false, true]) {
      const cam = perspective
        ? new PerspectiveCamera({
            fieldOfView: (45 * Math.PI) / 180,
            aspect: w / h,
            near: 0.1,
            far: 100,
          })
        : new OrthographicCamera({
            left: -11,
            right: 11,
            top: 11,
            bottom: -11,
            near: 0.1,
            far: 100,
          });
      const refCam = perspective
        ? new T.PerspectiveCamera(45, w / h, 0.1, 100)
        : new T.OrthographicCamera(-11, 11, 11, -11, 0.1, 100);
      cam.position.set(12, 8, 26);
      cam.lookAt(new Vector3());
      refCam.position.set(12, 8, 26);
      refCam.lookAt(0, 0, 0);
      for (const mode of ["mip", "isosurface"] as const) {
        volume.mode = mode;
        uniforms.u_renderstyle.value = mode === "mip" ? 0 : 1;
        uniforms.u_renderthreshold.value = volume.threshold ?? 0.5;
        if (renderer instanceof WebgpuRenderer)
          (pass as WebgpuScalarVolumePass).render(
            renderer,
            target,
            volume,
            cam,
          );
        else
          (pass as WebglScalarVolumePass).render(renderer, target, volume, cam);
        const actual = new Uint8Array(await renderer.readPixels(target)),
          reference = new Uint8Array(w * h * 4);
        ref.render(scene, refCam);
        ref.readRenderTargetPixels(rt, 0, 0, w, h, reference);
        let sum = 0,
          bad = 0,
          visible = 0,
          diff = 0;
        for (let i = 0; i < actual.length; i += 4) {
          if (reference[i + 3] > 12) visible++;
          if (actual[i + 3] > 12 !== reference[i + 3] > 12) bad++;
          for (let c = 0; c < 4; c++) {
            sum += Math.abs(actual[i + c] - reference[i + c]);
            diff = Math.max(diff, Math.abs(actual[i + c] - reference[i + c]));
          }
        }
        out.push({
          mode,
          perspective,
          visible,
          bad,
          mean: sum / actual.length,
          diff,
        });
      }
    }
    return out;
  } finally {
    pass.dispose();
    target.dispose();
    data.dispose();
    colorMap.dispose();
    renderer.dispose();
    geo.dispose();
    material.dispose();
    colors.dispose();
    texture.dispose();
    rt.dispose();
    ref.dispose();
  }
}
declare global {
  interface Window {
    scalarVolumeProbe: typeof probe;
  }
}
window.scalarVolumeProbe = probe;
document.body.dataset["scalarVolume"] = "ready";
