import * as T from "three";
import { parseThreeObject } from "fourJS";
import { VolumeRenderShader1 } from "three/addons/shaders/VolumeShader.js";
import { Box3, Matrix4, Vector3 } from "@fourjs/math";
import { Texture, RenderTarget, type ScalarVolume } from "@fourjs/render";
import {
  queryBoundsVisibility as glQuery,
  WebglRenderer,
  WebglScalarVolumePass,
} from "@fourjs/render-webgl";
import {
  queryBoundsVisibility as gpuQuery,
  WebgpuRenderer,
  WebgpuScalarVolumePass,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  PerspectiveCamera,
  resolveWorldTransforms,
  createFullscreenViewport,
} from "@fourjs/scene";

/** Compares every projected pixel of an asymmetric scalar field with the stock r187 volume shader. */
async function probe(gpu: boolean, reversedDepthBuffer = false) {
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
  await renderer.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer,
  });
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
  const panelGeometry = new T.BufferGeometry().copy(
    new T.PlaneGeometry(7.63, 8.37),
  );
  const panelMaterial = new T.MeshBasicMaterial({ color: 0x00ff00 });
  const panel = new T.Mesh(panelGeometry, panelMaterial);
  const panelScene = new T.Scene().add(panel);
  panel.renderOrder = -1;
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
        for (const placement of [
          "standalone",
          "front",
          "inside",
          "behind",
        ] as const) {
          volume.depthComposite = placement !== "standalone";
          if (volume.depthComposite) {
            panel.quaternion.copy(refCam.quaternion);
            panel.position
              .copy(refCam.position)
              .normalize()
              .multiplyScalar(
                placement === "front" ? 15 : placement === "inside" ? 0 : -15,
              );
            panelScene.add(panel);
            panelScene.updateMatrixWorld(true);
            const imported = parseThreeObject(panelScene.toJSON());
            try {
              resolveWorldTransforms(imported.root);
              renderer.render(
                imported.root,
                [
                  {
                    ...createFullscreenViewport(cam),
                    clearColor: [0, 0, 0, 0],
                  },
                ],
                undefined,
                target,
              );
            } finally {
              imported.dispose();
            }
            scene.add(panel);
          } else {
            panel.removeFromParent();
          }
          if (renderer instanceof WebgpuRenderer)
            (pass as WebgpuScalarVolumePass).render(
              renderer,
              target,
              volume,
              cam,
            );
          else
            (pass as WebglScalarVolumePass).render(
              renderer,
              target,
              volume,
              cam,
            );
          let depthVisibility: boolean[] | undefined;
          if (placement === "behind") {
            // The panel is 15 world units behind the origin. A query behind the volume exit, but in front of the panel, must fail after the volume writes its depth.
            const boxes = [-5, -12].map((distance) => {
              const center = cam.position
                .clone()
                .normalize()
                .multiplyScalar(distance);
              return new Box3(
                center.clone().addScalar(-0.04),
                center.clone().addScalar(0.04),
              );
            });
            const projection = new Matrix4()
              .copy(cam.projectionMatrix)
              .multiply(cam.viewMatrix);
            depthVisibility = Array.from(
              await (renderer instanceof WebglRenderer
                ? glQuery(renderer, target, projection, boxes)
                : gpuQuery(renderer, target, projection, boxes)),
            );
          }
          const actual = new Uint8Array(await renderer.readPixels(target)),
            reference = new Uint8Array(w * h * 4);
          ref.render(scene, refCam);
          ref.readRenderTargetPixels(rt, 0, 0, w, h, reference);
          let sum = 0,
            bad = 0,
            visible = 0,
            actualGreen = 0,
            green = 0,
            volumePixels = 0,
            diff = 0;
          for (let i = 0; i < actual.length; i += 4) {
            if (actual[i + 1] === 255 && actual[i] === 0) actualGreen++;
            if (reference[i + 3] > 12) {
              visible++;
              if (reference[i + 1] === 255 && reference[i] === 0) green++;
              else volumePixels++;
            }
            if (actual[i + 3] > 12 !== reference[i + 3] > 12) bad++;
            for (let c = 0; c < 4; c++) {
              sum += Math.abs(actual[i + c] - reference[i + c]);
              diff = Math.max(diff, Math.abs(actual[i + c] - reference[i + c]));
            }
          }
          out.push({
            mode,
            perspective,
            placement,
            green,
            volumePixels,
            actualGreen,
            depthVisibility,
            visible,
            bad,
            mean: sum / actual.length,
            diff,
          });
        }
      }
    }
    return out;
  } finally {
    pass.dispose();
    target.dispose();
    data.dispose();
    colorMap.dispose();
    renderer.dispose();
    panelGeometry.dispose();
    panelMaterial.dispose();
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
