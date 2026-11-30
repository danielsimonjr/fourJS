import {
  createSceneTransitionPass,
  RenderTarget,
  Texture,
} from "@fourjs/render";
import {
  registerEffectPipeline,
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import * as THREE from "three";
import { RenderTransitionPass } from "three/addons/postprocessing/RenderTransitionPass.js";

async function compare(gpu: boolean) {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new THREE.WebGLRenderer({ premultipliedAlpha: false });
  const rt = new THREE.WebGLRenderTarget(4, 1);
  const a = new THREE.Scene(),
    b = new THREE.Scene(),
    rc = new THREE.OrthographicCamera();
  a.onBeforeRender = () => reference.setClearColor(new THREE.Color(1, 0, 0), 1);
  b.onBeforeRender = () =>
    reference.setClearColor(new THREE.Color(0, 0, 1), 0.25);
  const pass = new RenderTransitionPass(a, rc, b, rc);
  pass.setSize(4, 1);
  const texels = new Uint8Array([
    0, 0, 0, 255, 90, 0, 0, 255, 160, 0, 0, 255, 255, 0, 0, 255,
  ]);
  const mask = new Texture({
    width: 4,
    height: 1,
    data: texels,
    role: "data",
    filter: "nearest",
  });
  const rm = new THREE.DataTexture(texels, 4, 1);
  rm.needsUpdate = true;
  pass.setTexture(rm);
  const from = new RenderTarget({ width: 4, height: 1 }),
    to = new RenderTarget({ width: 4, height: 1 }),
    target = new RenderTarget({ width: 4, height: 1 });
  const scene = new Scene(),
    view = createFullscreenViewport(new OrthographicCamera());
  try {
    native.render(
      scene,
      [{ ...view, clearColor: [0, 0, 1, 0.25] }],
      undefined,
      from,
    );
    native.render(
      scene,
      [{ ...view, clearColor: [1, 0, 0, 1] }],
      undefined,
      to,
    );
    const differences = [];
    for (const masked of [false, true]) {
      for (const progress of [0, 0.5, 1]) {
        native.renderEffect(
          createSceneTransitionPass({
            from,
            to,
            target,
            progress,
            mask: masked ? mask : undefined,
            threshold: 0.4,
          }),
        );
        pass.useTexture(masked);
        pass.setTextureThreshold(0.4);
        pass.setTransition(progress);
        pass.render(reference, rt);
        const actual = new Uint8Array(await native.readPixels(target)),
          oracle = new Uint8Array(16);
        reference.readRenderTargetPixels(rt, 0, 0, 4, 1, oracle);
        differences.push(
          Math.max(
            ...actual.map((value, index) => Math.abs(value - oracle[index])),
          ),
        );
      }
    }
    native.renderEffect(
      createSceneTransitionPass({
        from,
        to,
        target,
        progress: 0.5,
        mask,
        threshold: 0,
      }),
    );
    const hard = Array.from(new Uint8Array(await native.readPixels(target)));
    return { differences, hard };
  } finally {
    for (const resource of [
      rm,
      pass,
      rt,
      reference,
      mask,
      from,
      to,
      target,
      native,
    ])
      resource.dispose();
  }
}
declare global {
  interface Window {
    compareSceneTransition: typeof compare;
  }
}
window.compareSceneTransition = compare;
document.body.dataset["transition"] = "ready";
