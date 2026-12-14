import * as T from "three";
import { VolumeRenderShader1 } from "three/addons/shaders/VolumeShader.js";
import { WaterRefractionShader } from "three/addons/shaders/WaterRefractionShader.js";
import { PlanarSurface } from "fourJS";
import { Matrix4 } from "@fourjs/math";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { RenderTarget, Texture } from "@fourjs/render";
import { WebglScalarVolumePass } from "@fourjs/render-webgl";
import { WebgpuScalarVolumePass } from "@fourjs/render-webgpu";
import { Scene, createFullscreenViewport } from "@fourjs/scene";
import { createAddonSceneInputs } from "./addon-scene-inputs-page.mjs";
import {
  FIELD_OF_VIEW,
  SIZE,
  GATES,
  BOX_COLOR,
  SPHERE_COLOR,
  CLEAR,
} from "./addon-scene-inputs-expected.mjs";
import {
  DUDV,
  TINT,
  LUT,
  rows,
  field,
} from "./addon-scene-volume-expected.mjs";

// The r187 addons are GLSL ShaderMaterials on both projects. Feed their
// samplers from the matching backend's harness, flipping WebGPU to bottom up.
async function diffuseTexture(ref, gpu) {
  const raw = await ref.renderer.readRenderTargetPixelsAsync(
    ref.color,
    0,
    0,
    SIZE,
    SIZE,
  );
  const texture = new T.DataTexture(raw, SIZE, SIZE);
  texture.flipY = gpu;
  texture.minFilter = texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
async function probe(gpu) {
  const session = await createAddonSceneInputs(gpu);
  const { native, reference: ref } = session;
  const { renderer, camera } = native;
  const view = createFullscreenViewport(camera);
  const gl = new T.WebGLRenderer();
  const rt = new T.WebGLRenderTarget(SIZE, SIZE);
  gl.setRenderTarget(rt);
  gl.setClearColor(new T.Color(...CLEAR), 1);
  const target = new RenderTarget({ width: SIZE, height: SIZE });
  const pass = gpu ? new WebgpuScalarVolumePass() : new WebglScalarVolumePass();
  const diffuse = await diffuseTexture(ref, gpu);
  const bytes = new Uint8Array(DUDV);
  const dudv = new Texture({
    width: 2,
    height: 2,
    data: bytes,
    role: "data",
    wrap: "repeat",
    filter: "nearest",
  });
  const td = new T.DataTexture(bytes, 2, 2);
  td.wrapS = td.wrapT = T.RepeatWrapping;
  td.needsUpdate = true;
  const lut = new Uint8Array(LUT);
  const colorMap = new Texture({
    width: 2,
    height: 1,
    data: lut,
    filter: "linear",
  });
  const colors = new T.DataTexture(lut, 2, 1);
  colors.minFilter = colors.magFilter = T.LinearFilter;
  colors.needsUpdate = true;
  const results = [];
  const saved = [];
  // The harness leaves its normal materials bound. Restore flat colour
  // for the foreground geometry while retaining both live cameras.
  for (const [object, color] of [
    [native.box, BOX_COLOR],
    [native.sphere, SPHERE_COLOR],
    [ref.box, BOX_COLOR],
    [ref.sphere, SPHERE_COLOR],
  ]) {
    saved.push([object, object.material]);
    object.material = object.isMesh
      ? new T.MeshBasicMaterial({ color: new T.Color(...color) })
      : new UnlitMaterial({ color });
  }
  const tc = ref.camera;
  tc.updateMatrixWorld();
  try {
    for (const row of rows) {
      if (row.kind === "water") {
        const color = row.color ?? TINT;
        const extent = 2 * Math.tan(FIELD_OF_VIEW / 2);
        const geometry = planeGeometry({ width: extent, height: extent });
        const surface = new PlanarSurface(geometry, {
          width: SIZE,
          height: SIZE,
          color,
          mode: "refraction",
          dudvMap: dudv,
          projectedCapture: native.color.colorTexture,
        });
        const scene = new Scene();
        scene.add(surface);
        const center = new T.Vector3(0, 0, -1).applyMatrix4(tc.matrixWorld);
        surface.position.set(...center.toArray());
        surface.rotation.copy(camera.rotation);
        surface.time = row.time;
        if (!surface.capture(renderer, scene, camera))
          throw Error("missing refraction projection");
        renderer.render(scene, [view], undefined, target);
        const textureMatrix = new T.Matrix4()
          .makeScale(1 / extent, 1 / extent, 1)
          .setPosition(0.5, 0.5, 0);
        const material = new T.ShaderMaterial({
          ...WaterRefractionShader,
          uniforms: {
            color: { value: new T.Color(...color) },
            time: { value: row.time },
            tDiffuse: { value: diffuse },
            tDudv: { value: td },
            textureMatrix: { value: textureMatrix },
          },
        });
        const plane = new T.Mesh(new T.PlaneGeometry(extent, extent), material);
        plane.position.copy(center);
        plane.quaternion.copy(tc.quaternion);
        gl.render(new T.Scene().add(plane), tc);
        plane.geometry.dispose();
        material.dispose();
        surface.dispose();
        geometry.dispose();
      } else {
        const voxels = field(row);
        const data = new Texture({
          dimension: "3d",
          width: 4,
          height: 4,
          depth: 4,
          format: "r8unorm",
          filter: "linear",
          data: voxels,
        });
        const volumeTexture = new T.Data3DTexture(voxels, 4, 4, 4);
        volumeTexture.format = T.RedFormat;
        volumeTexture.minFilter = volumeTexture.magFilter = T.LinearFilter;
        volumeTexture.needsUpdate = true;
        const limits = [0.1, row.high ?? 0.8];
        const threshold = row.threshold ?? 0.5;
        const matrix = tc.matrixWorld
          .clone()
          .multiply(
            new T.Matrix4().makeScale(3, 3, 1).setPosition(-4.5, -4.5, -10.5),
          );
        renderer.render(
          native.scene,
          [{ ...view, clearColor: CLEAR }],
          undefined,
          target,
        );
        pass.render(
          renderer,
          target,
          {
            data,
            colorMap,
            mode: row.kind,
            threshold,
            colorLimits: limits,
            depthComposite: true,
            matrixWorld: new Matrix4().fromArray(matrix.elements),
          },
          camera,
        );
        const material = new T.ShaderMaterial({
          ...VolumeRenderShader1,
          side: T.BackSide,
          uniforms: {
            u_data: { value: volumeTexture },
            u_cmdata: { value: colors },
            u_size: { value: new T.Vector3(4, 4, 4) },
            u_clim: { value: new T.Vector2(...limits) },
            u_renderstyle: { value: row.kind === "mip" ? 0 : 1 },
            u_renderthreshold: { value: threshold },
          },
        });
        const box = new T.Mesh(
          new T.BoxGeometry(4, 4, 4).translate(1.5, 1.5, 1.5),
          material,
        );
        box.applyMatrix4(matrix);
        box.renderOrder = 1;
        ref.scene.add(box);
        gl.render(ref.scene, tc);
        box.removeFromParent();
        box.geometry.dispose();
        material.dispose();
        volumeTexture.dispose();
        data.dispose();
      }
      const actual = new Uint8Array(await renderer.readPixels(target));
      const reference = new Uint8Array(actual.length);
      gl.readRenderTargetPixels(rt, 0, 0, SIZE, SIZE, reference);
      results.push(
        GATES.map(({ bx, by }) => {
          const i = 4 * (by * SIZE + bx);
          return [
            Array.from(actual.slice(i, i + 4)),
            Array.from(reference.slice(i, i + 4)),
          ];
        }),
      );
    }
    return results;
  } finally {
    for (const [object, material] of saved) {
      object.material.dispose();
      object.material = material;
    }
    for (const resource of [
      diffuse,
      pass,
      td,
      dudv,
      colorMap,
      colors,
      rt,
      target,
      gl,
    ])
      resource.dispose();
    await session.dispose();
  }
}
window.volumeWater = probe;
document.body.dataset.volumeWater = "ready";
