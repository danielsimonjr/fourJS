import * as T from "three";
import { planeGeometry } from "@fourjs/geometry";
import { ShadowMaterial, StandardMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import { WebglRenderer, registerShadowPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  DirectionalLight,
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  expectedShadowCutout,
  SHADOW_CUTOUT_ROWS,
} from "./shadow-cutout-expected.mjs";

// r187's shadow depth material derives its tested alpha from its own opacity
// (1) times the caster map's alpha channel — the caster's own base colour
// alpha never reaches it — so both engines drive the row's coverage through a
// 1×1 map whose alpha is the row's value, and both casters keep an opaque
// base colour. The receiver is a full-width ShadowMaterial plane of opacity
// RECEIVER_OPACITY over the opaque clear color, the caster an invisible
// half-width plane off-axis to the left, and the readback samples row 8
// (the vertical middle, so either readback row convention agrees) at column
// 3 inside the silhouette and column 12 outside it. Bias stays 0 on both.
//
// `gpu` selects fourJS's backend: the WebGPU project passes true and draws
// the native side through `WebgpuRenderer`. The r187 side stays the
// `WebGLRenderer` on both projects on purpose: the rule under test is
// `WebGLShadowMap.getDepthMaterial`'s — `alphaTest` copied (fixed 0.5 under
// `alphaToCoverage`), `map` shared, opacity never copied. r187's node
// renderer shadows through a different path (`Renderer.renderObject`'s
// overrideMaterial block copies only `_alphaTest` and `alphaMap`, never
// `map`, and applies no `alphaToCoverage` approximation), so pointing the
// WebGPU project's reference at `WebGPURenderer` would compare fourJS against
// a different r187 rule, not the one the packet cites.
const SAMPLE_XS = [3, 12];
const SAMPLE_ROW = 8;
const SIZE = 16;

/** One 1×1 white texel whose alpha channel is the row's coverage. */
const alphaTexture = (alpha) =>
  new Texture({
    width: 1,
    height: 1,
    format: "rgba8unorm",
    filter: "nearest",
    colorSpace: "linear",
    role: "data",
    data: new Uint8Array([255, 255, 255, Math.round(alpha * 255)]),
  });

const read = (bytes) =>
  SAMPLE_XS.flatMap((x) =>
    Array.from(
      bytes.slice(4 * (SAMPLE_ROW * SIZE + x), 4 * (SAMPLE_ROW * SIZE + x + 1)),
    ),
  );

window.shadowCutoutProbe = async (gpu = false) => {
  if (!gpu) registerShadowPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  native.resize(SIZE, SIZE);
  const ref = new T.WebGLRenderer({ antialias: false });
  ref.shadowMap.enabled = true;
  ref.shadowMap.type = T.BasicShadowMap;
  const target = new RenderTarget({ width: SIZE, height: SIZE });
  const rt = new T.WebGLRenderTarget(SIZE, SIZE);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  rc.updateProjectionMatrix();

  const geometry = planeGeometry({ width: 2, height: 2 }),
    half = planeGeometry({ width: 1, height: 2 });
  const receiverMaterial = new ShadowMaterial({ opacity: 0.5 });
  const receiver = new Mesh(geometry, receiverMaterial);
  receiver.castShadow = false;
  receiver.receiveShadow = true;
  const casterMaterial = new StandardMaterial({
    unlit: true,
    colorWrite: false,
    depthWrite: false,
    shadowSide: "double",
    transparent: true,
  });
  const caster = new Mesh(half, casterMaterial);
  caster.position.set(-0.5, 0, 0.4);
  const sun = new DirectionalLight({
    castShadow: true,
    shadow: { extent: 2, mapSize: 64, far: 10, bias: 0 },
  });
  sun.position.z = 2;
  const scene = new Scene();
  scene.add(receiver, caster, sun);

  const rsun = new T.DirectionalLight();
  rsun.position.set(0, 0, 2);
  rsun.castShadow = true;
  rsun.shadow.mapSize.set(64, 64);
  Object.assign(rsun.shadow.camera, {
    left: -2,
    right: 2,
    top: 2,
    bottom: -2,
    near: 0.1,
    far: 10,
  });
  rsun.shadow.camera.updateProjectionMatrix();
  const rreceiver = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShadowMaterial({ opacity: 0.5 }),
  );
  rreceiver.receiveShadow = true;
  rreceiver.castShadow = false;
  const rcaster = new T.Mesh(
    new T.PlaneGeometry(1, 2),
    new T.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      side: T.DoubleSide,
      transparent: true,
    }),
  );
  rcaster.position.set(-0.5, 0, 0.4);
  rcaster.castShadow = true;
  const refScene = new T.Scene();
  refScene.add(rreceiver, rcaster, rsun, rsun.target);

  const rows = [];
  const trash = [];
  try {
    for (const row of SHADOW_CUTOUT_ROWS) {
      // `alpha: null` means the caster carries **no map at all** — r187 then
      // creates no depth-material variant and its depth alpha stays 1, so the
      // row must not be driven by a zero-alpha texture standing in for "none".
      const nativeMap = row.alpha === null ? null : alphaTexture(row.alpha);
      const refMap =
        row.alpha === null
          ? null
          : new T.DataTexture(
              new Uint8Array([255, 255, 255, Math.round(row.alpha * 255)]),
              1,
              1,
            );
      if (refMap) refMap.needsUpdate = true;
      if (nativeMap) trash.push(nativeMap);
      if (refMap) trash.push(refMap);
      casterMaterial.map = nativeMap;
      casterMaterial.alphaCutoff = row.cutoff ?? null;
      casterMaterial.alphaToCoverage = row.alphaToCoverage;
      // The caster's own surface alpha. r187's depth material never reads it
      // (its alpha is its own opacity times the map), so a row that sets it
      // below 1 is what catches a fourJS snapshot that multiplies it in.
      casterMaterial.opacity = row.opacity ?? 1;
      casterMaterial.baseColor[3] = row.baseAlpha ?? 1;
      rcaster.material.map = refMap;
      rcaster.material.alphaTest = row.alphaToCoverage ? 0 : (row.cutoff ?? 0);
      rcaster.material.alphaToCoverage = row.alphaToCoverage;
      rcaster.material.opacity = row.opacity ?? 1;
      rcaster.material.needsUpdate = true;

      resolveWorldTransforms(scene);
      native.render(
        scene,
        [
          {
            ...createFullscreenViewport(camera),
            clearColor: [0.25, 0.5, 1, 1],
          },
        ],
        undefined,
        target,
      );
      const actual = read(new Uint8Array(await native.readPixels(target)));
      ref.setRenderTarget(rt);
      ref.setClearColor(new T.Color(0.25, 0.5, 1), 1);
      ref.render(refScene, rc);
      const pixels = new Uint8Array(SIZE * SIZE * 4);
      ref.readRenderTargetPixels(rt, 0, 0, SIZE, SIZE, pixels);
      const reference = read(pixels);
      rows.push({
        ...row,
        actual,
        reference,
        expected: expectedShadowCutout(row),
      });
    }
  } finally {
    for (const item of trash) item.dispose();
    rreceiver.geometry.dispose();
    rreceiver.material.dispose();
    rcaster.geometry.dispose();
    rcaster.material.dispose();
    rsun.dispose();
    rt.dispose();
    receiverMaterial.dispose();
    casterMaterial.dispose();
    half.dispose();
    geometry.dispose();
    target.dispose();
    ref.dispose();
    native.dispose();
  }
  return rows;
};
document.body.dataset.shadowCutout = "ready";
