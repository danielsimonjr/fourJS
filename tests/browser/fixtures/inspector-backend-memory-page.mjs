import { MemoryInspector } from "fourJS/diagnostics";
import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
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

/**
 * Program counts, buffer bytes and texture bytes for the scene the application
 * built, beside r187's own `renderer.info` record.
 *
 * `describeScene` is what an application passes `MemoryInspector` as its third
 * argument: it walks the live meshes and reports one program key per distinct
 * compiled variant, one buffer per distinct geometry, one texture per distinct
 * sampled map and one entry per offscreen target still retained. The check file
 * computes the expected integers from the same literal sizes without calling
 * either engine, and separately derives what r187's record must say for the same
 * scene: r187 bills a vertex stage and a fragment stage per surface variant, so
 * its program count is twice the variant count, and it bills a target's colour
 * texture at one sample with no resolve image.
 */
window.backendMemoryCounts = async (gpu) => {
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const host = document.createElement("div");
  const scene = new Scene(),
    rs = new T.Scene();
  const targets = [];
  const describeScene = () => {
    const programs = [],
      geometries = [],
      buffers = [],
      textures = [];
    for (const child of scene.children) {
      if (!(child instanceof Mesh)) continue;
      const material = child.material;
      programs.push(
        material.map === null ? material.kind : material.kind + ":map",
      );
      if (!geometries.includes(child.geometry)) {
        geometries.push(child.geometry);
        buffers.push({ byteLength: child.geometry.byteLength });
      }
      if (material.map !== null && !textures.includes(material.map))
        textures.push({
          width: material.map.width,
          height: material.map.height,
        });
    }
    return {
      programs,
      buffers,
      textures,
      targets: targets.map(({ target, depthBytesPerTexel }) => ({
        width: target.width,
        height: target.height,
        samples: target.samples,
        depthBytesPerTexel,
      })),
    };
  };
  const panel = new MemoryInspector(host, native, describeScene);
  await native.initialize({ canvas: document.createElement("canvas") });
  await ref.init();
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
  const positions = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
  const geo = new BufferGeometry({ positions });
  const rg = new T.BufferGeometry();
  rg.setAttribute("position", new T.BufferAttribute(positions, 3));
  const rows = [];
  const draw = (nativeTarget) => {
    resolveWorldTransforms(scene);
    native.render(scene, [view], undefined, nativeTarget);
    ref.setRenderTarget(null);
    ref.render(rs, rc);
  };
  const capture = (label) => {
    const sample = panel.sample();
    const memory = ref.info.memory;
    rows.push({
      label,
      native: sample.backend,
      dom: [...host.querySelectorAll("tr")]
        .slice(-3)
        .map((row) =>
          [...row.querySelectorAll("td")].map((td) => td.textContent),
        ),
      ref: {
        programs: memory.programs,
        attributeBytes: memory.attributesSize,
        indexAttributeBytes: memory.indexAttributesSize,
        textureBytes: memory.texturesSize,
        renderTargets: memory.renderTargets,
      },
    });
  };
  let unlit,
    unlit2,
    mapped,
    basic,
    basic2,
    basicMapped,
    tex4,
    rtex4,
    tex8,
    rtex8,
    msaa,
    rmsaa,
    indexedPositions,
    geoIndexed,
    rgIndexed,
    depthTarget,
    rDepth;
  try {
    draw();
    capture("baseline");
    unlit = new UnlitMaterial({ color: [1, 0, 0, 1] });
    basic = new T.MeshBasicMaterial({ color: 0xff0000 });
    scene.add(new Mesh(geo, unlit));
    rs.add(new T.Mesh(rg, basic));
    draw();
    capture("one program, one buffer");
    // Two *distinct* material instances whose only difference is a uniform:
    // the description must still count one variant, and r187's stage cache
    // must still hold one vertex/fragment pair for both.
    unlit2 = new UnlitMaterial({ color: [0, 0, 1, 1] });
    basic2 = new T.MeshBasicMaterial({ color: 0x0000ff });
    scene.add(new Mesh(geo, unlit2));
    rs.add(new T.Mesh(rg, basic2));
    draw();
    capture("distinct materials, one variant");
    // A second geometry that carries an index: its byteLength includes the
    // 6-byte UnsignedShort index stream beside the 36-byte positions, while
    // r187 bills the two streams in separate attribute and index rows.
    indexedPositions = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
    geoIndexed = new BufferGeometry({
      positions: indexedPositions,
      indices: new Uint16Array([0, 1, 2]),
    });
    rgIndexed = new T.BufferGeometry();
    rgIndexed.setAttribute(
      "position",
      new T.BufferAttribute(indexedPositions, 3),
    );
    rgIndexed.setIndex(new T.BufferAttribute(new Uint16Array([0, 1, 2]), 1));
    scene.add(new Mesh(geoIndexed, unlit));
    rs.add(new T.Mesh(rgIndexed, basic));
    draw();
    capture("indexed geometry");
    scene.add(new Mesh(geo, unlit));
    rs.add(new T.Mesh(rg, basic));
    draw();
    capture("shared material");
    tex4 = new Texture({ width: 4, height: 4, data: new Uint8Array(64) });
    rtex4 = new T.DataTexture(new Uint8Array(64), 4, 4);
    rtex4.needsUpdate = true;
    mapped = new UnlitMaterial({ color: [0, 1, 0, 1], map: tex4 });
    basicMapped = new T.MeshBasicMaterial({ color: 0x00ff00, map: rtex4 });
    scene.add(new Mesh(geo, mapped));
    rs.add(new T.Mesh(rg, basicMapped));
    draw();
    capture("4x4 texture");
    tex8 = new Texture({ width: 8, height: 8, data: new Uint8Array(256) });
    rtex8 = new T.DataTexture(new Uint8Array(256), 8, 8);
    rtex8.needsUpdate = true;
    mapped.map = tex8;
    basicMapped.map = rtex8;
    basicMapped.needsUpdate = true;
    tex4.dispose();
    rtex4.dispose();
    draw();
    capture("8x8 texture");
    msaa = new RenderTarget({ width: 4, height: 4, depth: false, samples: 4 });
    rmsaa = new T.RenderTarget(4, 4, {
      depthBuffer: false,
      stencilBuffer: false,
      samples: 4,
    });
    targets.push({ target: msaa, depthBytesPerTexel: 0 });
    draw(msaa);
    ref.setRenderTarget(rmsaa);
    ref.render(rs, rc);
    ref.setRenderTarget(null);
    capture("4x4 multisample target");
    msaa.dispose();
    rmsaa.dispose();
    targets.length = 0;
    draw();
    capture("released target");
    // A target with a samplable depth attachment: the description bills the
    // depth texels beside the colour ones, and r187's record bills the depth
    // texture it allocates for the same target at its own four bytes a texel.
    depthTarget = new RenderTarget({ width: 4, height: 4, depthTexture: true });
    rDepth = new T.RenderTarget(4, 4, { stencilBuffer: false });
    rDepth.depthTexture = new T.DepthTexture(4, 4);
    targets.push({ target: depthTarget, depthBytesPerTexel: 4 });
    draw(depthTarget);
    ref.setRenderTarget(rDepth);
    ref.render(rs, rc);
    ref.setRenderTarget(null);
    capture("depth-textured target");
    depthTarget.dispose();
    rDepth.dispose();
    targets.length = 0;
    draw();
    capture("released depth target");
    return {
      rows,
      geometryBytes: geo.byteLength,
      indexedGeometryBytes: geoIndexed.byteLength,
      targetBytes: 320,
    };
  } finally {
    native.dispose();
    ref.dispose();
    panel.dispose();
    geo.dispose();
    rg.dispose();
    geoIndexed?.dispose();
    rgIndexed?.dispose();
    unlit?.dispose();
    unlit2?.dispose();
    mapped?.dispose();
    basic?.dispose();
    basic2?.dispose();
    basicMapped?.dispose();
    tex4?.dispose();
    rtex4?.dispose();
    tex8?.dispose();
    rtex8?.dispose();
    msaa?.dispose();
    rmsaa?.dispose();
    depthTarget?.dispose();
    rDepth?.dispose();
  }
};
document.body.dataset.backendMemoryCounts = "ready";
