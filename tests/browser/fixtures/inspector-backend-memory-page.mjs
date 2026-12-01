import { MemoryInspector } from "fourJS/diagnostics";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import { Memory } from "three/addons/inspector/tabs/Memory.js";

window.backendMemory = async (gpu) => {
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const host = document.createElement("div");
  const panel = new MemoryInspector(host, native),
    reference = new Memory();
  const beforeInit = panel.sample().renderer;
  await native.initialize({ canvas: document.createElement("canvas") });
  await ref.init();
  const scene = new Scene(),
    rs = new T.Scene();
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
  const view = createFullscreenViewport(camera);
  const geo = planeGeometry({ width: 2, height: 2 }),
    rg = new T.PlaneGeometry(2, 2);
  const material = new UnlitMaterial({ color: [1, 0, 0, 1] }),
    rm = new T.MeshBasicMaterial({ color: 0xff0000 });
  const tex = new Texture({ width: 4, height: 2, data: new Uint8Array(32) });
  const rtex = new T.DataTexture(new Uint8Array(32), 4, 2);
  rtex.needsUpdate = true;
  const target = new RenderTarget({ width: 4, height: 2, depth: false });
  const rt = new T.RenderTarget(4, 2, {
    depthBuffer: false,
    stencilBuffer: false,
  });
  rt.texture.colorSpace = T.NoColorSpace;
  const multisample = new RenderTarget({
    width: 4,
    height: 2,
    depth: false,
    samples: 4,
  });
  const referenceMultisample = new T.RenderTarget(4, 2, {
    depthBuffer: false,
    stencilBuffer: false,
    samples: 4,
  });
  const hdr = new RenderTarget({
    width: 4,
    height: 2,
    depth: false,
    format: "rgba16float",
  });
  const referenceHdr = new T.RenderTarget(4, 2, {
    depthBuffer: false,
    stencilBuffer: false,
    type: T.HalfFloatType,
  });
  const draw = (nativeTarget = target, threeTarget = rt) => {
    resolveWorldTransforms(scene);
    native.render(scene, [view], undefined, nativeTarget);
    ref.setRenderTarget(threeTarget);
    ref.render(rs, rc);
  };
  const rows = [];
  function capture(label) {
    const snapshot = panel.sample().renderer;
    reference.updateText({ getRenderer: () => ref });
    rows.push({
      label,
      native: snapshot,
      dom: [...host.querySelectorAll("tr")]
        .slice(-3)
        .map((row) =>
          [...row.querySelectorAll("td")].map((td) => td.textContent),
        ),
      ref: {
        geometries: Number(reference.geometries.data[1].textContent),
        textures: Number(reference.textures.data[1].textContent),
        targets: Number(reference.renderTargets.data[1].textContent),
        textureBytes: ref.info.memory.texturesSize,
      },
    });
  }
  try {
    capture("described");
    await native.prepareTexture(tex);
    ref.initTexture(rtex);
    capture("upload");
    await native.prepareTexture(tex);
    ref.initTexture(rtex);
    capture("reuse texture");
    tex.dispose();
    rtex.dispose();
    capture("dispose description");
    const preparedAfterDisposal = await native.prepareTexture(tex);
    capture("release texture");
    draw();
    capture("allocate target");
    const mesh = new Mesh(geo, material);
    scene.add(mesh);
    rs.add(new T.Mesh(rg, rm));
    draw();
    capture("allocate geometry");
    scene.add(new Mesh(geo, material));
    rs.add(new T.Mesh(rg, rm));
    draw();
    capture("shared geometry");
    target.resize(8, 4);
    rt.setSize(8, 4);
    draw();
    capture("resize target");
    const nativePixel = Array.from(
      new Uint8Array(await native.readPixels(target)).slice(0, 4),
    );
    const threePixel = Array.from(
      (await ref.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1)).slice(0, 4),
    );
    target.dispose();
    rt.dispose();
    native.render(scene, [view], undefined, target);
    capture("release target");
    draw(multisample, referenceMultisample);
    capture("multisample target");
    const nativeMsPixel = Array.from(
      new Uint8Array(await native.readPixels(multisample)).slice(0, 4),
    );
    const threeMsPixel = Array.from(
      (
        await ref.readRenderTargetPixelsAsync(referenceMultisample, 0, 0, 1, 1)
      ).slice(0, 4),
    );
    const floatTargets = native.capabilities.floatRenderTargets;
    if (floatTargets) {
      draw(hdr, referenceHdr);
      capture("additional half-float target");
    }
    native.dispose();
    return {
      beforeInit,
      floatTargets,
      rows,
      nativePixel,
      threePixel,
      nativeMsPixel,
      threeMsPixel,
      preparedAfterDisposal,
      disposed: panel.sample().renderer,
    };
  } finally {
    native.dispose();
    ref.dispose();
    panel.dispose();
    geo.dispose();
    rg.dispose();
    material.dispose();
    rm.dispose();
    target.dispose();
    rt.dispose();
    tex.dispose();
    rtex.dispose();
    multisample.dispose();
    referenceMultisample.dispose();
    hdr.dispose();
    referenceHdr.dispose();
  }
};
document.body.dataset.backendMemory = "ready";
