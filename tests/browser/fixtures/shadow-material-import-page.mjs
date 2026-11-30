import * as T from "three";
import { parseThreeObject, writeThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer, registerShadowPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Compare an imported shadow catcher and its exported Three material against r187. */
window.shadowReceiverImportProbe = async (gpu) => {
  registerShadowPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGLRenderer();
  ref.shadowMap.enabled = true;
  ref.shadowMap.type = T.BasicShadowMap;
  const target = new RenderTarget({ width: 16, height: 16 }),
    rt = new T.WebGLRenderTarget(16, 16);
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 2;
  resolveWorldTransforms(camera);
  const source = new T.Scene(),
    rsun = new T.DirectionalLight();
  rsun.position.z = 2;
  rsun.position.y = 0;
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
  const m = new T.ShadowMaterial(),
    receiver = new T.Mesh(new T.PlaneGeometry(2, 2), m);
  const caster = new T.Mesh(
    new T.PlaneGeometry(1, 2),
    new T.MeshBasicMaterial({
      shadowSide: T.DoubleSide,
      colorWrite: false,
      depthWrite: false,
    }),
  );
  caster.position.set(-0.5, 0, 0.4);
  caster.castShadow = true;
  source.add(receiver, caster, rsun, rsun.target);
  source.updateMatrixWorld(true);
  const rows = [];
  const read = (bytes) =>
    [3, 12].flatMap((x) =>
      Array.from(bytes.slice(4 * (8 * 16 + x), 4 * (8 * 16 + x + 1))),
    );
  try {
    for (const [color, opacity, enabled, cast] of [
      [0, 0.5, true, true],
      [0xff2200, 0.8, true, true],
      [0x4466ff, 1, false, true],
      [0xff0000, 1, true, false],
    ]) {
      m.color.setHex(color);
      m.opacity = opacity;
      receiver.receiveShadow = enabled;
      rsun.castShadow = cast;
      const asset = parseThreeObject(source.toJSON());
      try {
        resolveWorldTransforms(asset.root);
        renderer.render(
          asset.root,
          [
            {
              ...createFullscreenViewport(camera),
              clearColor: [0.25, 0.5, 1, 1],
            },
          ],
          undefined,
          target,
        );
        const native = read(new Uint8Array(await renderer.readPixels(target)));
        ref.setRenderTarget(rt);
        ref.setClearColor(new T.Color(0.25, 0.5, 1), 1);
        ref.render(source, rc);
        const pixels = new Uint8Array(16 * 16 * 4);
        ref.readRenderTargetPixels(rt, 0, 0, 16, 16, pixels);
        const imported = asset.nodes.get(receiver.uuid);
        const restored = new T.ObjectLoader().parse(writeThreeObject(imported));
        rows.push([
          native,
          read(pixels),
          restored.material.type,
          restored.receiveShadow,
          restored.material.color.getHex(),
          restored.material.opacity,
        ]);
        restored.geometry.dispose();
        restored.material.dispose();
      } finally {
        asset.dispose();
      }
    }
    return rows;
  } finally {
    for (const mesh of [caster, receiver]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    rsun.dispose();
    rt.dispose();
    target.dispose();
    ref.dispose();
    renderer.dispose();
  }
};
document.body.dataset.shadowReceiverImport = "ready";
