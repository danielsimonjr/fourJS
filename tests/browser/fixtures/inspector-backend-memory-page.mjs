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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/inspector-backend-memory-page.json" with { type: "json" };

window.backendMemory = async (gpu) => {
  const r187 = recordedPage(recording).inOrder(
    `resources ${gpu ? "webgpu" : "webgl"}`,
  );
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const host = document.createElement("div");
  const panel = new MemoryInspector(host, native);
  const beforeInit = panel.sample().renderer;
  await native.initialize({ canvas: document.createElement("canvas") });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const view = createFullscreenViewport(camera);
  const geo = planeGeometry({ width: 2, height: 2 });
  const material = new UnlitMaterial({ color: [1, 0, 0, 1] });
  const tex = new Texture({ width: 4, height: 2, data: new Uint8Array(32) });
  const target = new RenderTarget({ width: 4, height: 2, depth: false });
  const multisample = new RenderTarget({
    width: 4,
    height: 2,
    depth: false,
    samples: 4,
  });
  const hdr = new RenderTarget({
    width: 4,
    height: 2,
    depth: false,
    format: "rgba16float",
  });
  const draw = (nativeTarget = target) => {
    resolveWorldTransforms(scene);
    native.render(scene, [view], undefined, nativeTarget);
  };
  const rows = [];
  function capture(label) {
    const snapshot = panel.sample().renderer;
    rows.push({
      label,
      native: snapshot,
      dom: [...host.querySelectorAll("tr")]
        .slice(-3)
        .map((row) =>
          [...row.querySelectorAll("td")].map((td) => td.textContent),
        ),
      ref: r187("memory"),
    });
  }
  try {
    capture("described");
    await native.prepareTexture(tex);
    capture("upload");
    await native.prepareTexture(tex);
    capture("reuse texture");
    tex.dispose();
    capture("dispose description");
    const preparedAfterDisposal = await native.prepareTexture(tex);
    capture("release texture");
    draw();
    capture("allocate target");
    const mesh = new Mesh(geo, material);
    scene.add(mesh);
    draw();
    capture("allocate geometry");
    scene.add(new Mesh(geo, material));
    draw();
    capture("shared geometry");
    target.resize(8, 4);
    draw();
    capture("resize target");
    const nativePixel = Array.from(
      new Uint8Array(await native.readPixels(target)).slice(0, 4),
    );
    const threePixel = r187("pixel");
    target.dispose();
    native.render(scene, [view], undefined, target);
    capture("release target");
    draw(multisample);
    capture("multisample target");
    const nativeMsPixel = Array.from(
      new Uint8Array(await native.readPixels(multisample)).slice(0, 4),
    );
    const threeMsPixel = r187("multisample pixel");
    const floatTargets = native.capabilities.floatRenderTargets;
    if (floatTargets) {
      draw(hdr);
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
    panel.dispose();
    geo.dispose();
    material.dispose();
    target.dispose();
    tex.dispose();
    multisample.dispose();
    hdr.dispose();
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
  const r187 = recordedPage(recording).inOrder(
    `counts ${gpu ? "webgpu" : "webgl"}`,
  );
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const host = document.createElement("div");
  const scene = new Scene();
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
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const view = createFullscreenViewport(camera);
  const positions = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
  const geo = new BufferGeometry({ positions });
  const rows = [];
  const draw = (nativeTarget) => {
    resolveWorldTransforms(scene);
    native.render(scene, [view], undefined, nativeTarget);
  };
  const capture = (label) => {
    const sample = panel.sample();
    rows.push({
      label,
      native: sample.backend,
      dom: [...host.querySelectorAll("tr")]
        .slice(-3)
        .map((row) =>
          [...row.querySelectorAll("td")].map((td) => td.textContent),
        ),
      ref: r187("memory"),
    });
  };
  let unlit,
    unlit2,
    mapped,
    tex4,
    tex8,
    msaa,
    indexedPositions,
    geoIndexed,
    depthTarget;
  try {
    draw();
    capture("baseline");
    unlit = new UnlitMaterial({ color: [1, 0, 0, 1] });
    scene.add(new Mesh(geo, unlit));
    draw();
    capture("one program, one buffer");
    // Two *distinct* material instances whose only difference is a uniform:
    // the description must still count one variant, and r187's stage cache
    // must still hold one vertex/fragment pair for both.
    unlit2 = new UnlitMaterial({ color: [0, 0, 1, 1] });
    scene.add(new Mesh(geo, unlit2));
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
    scene.add(new Mesh(geoIndexed, unlit));
    draw();
    capture("indexed geometry");
    scene.add(new Mesh(geo, unlit));
    draw();
    capture("shared material");
    tex4 = new Texture({ width: 4, height: 4, data: new Uint8Array(64) });
    mapped = new UnlitMaterial({ color: [0, 1, 0, 1], map: tex4 });
    scene.add(new Mesh(geo, mapped));
    draw();
    capture("4x4 texture");
    tex8 = new Texture({ width: 8, height: 8, data: new Uint8Array(256) });
    mapped.map = tex8;
    tex4.dispose();
    draw();
    capture("8x8 texture");
    msaa = new RenderTarget({ width: 4, height: 4, depth: false, samples: 4 });
    targets.push({ target: msaa, depthBytesPerTexel: 0 });
    draw(msaa);
    capture("4x4 multisample target");
    msaa.dispose();
    targets.length = 0;
    draw();
    capture("released target");
    // A target with a samplable depth attachment: the description bills the
    // depth texels beside the colour ones, and r187's record bills the depth
    // texture it allocates for the same target at its own four bytes a texel.
    depthTarget = new RenderTarget({ width: 4, height: 4, depthTexture: true });
    targets.push({ target: depthTarget, depthBytesPerTexel: 4 });
    draw(depthTarget);
    capture("depth-textured target");
    depthTarget.dispose();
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
    panel.dispose();
    geo.dispose();
    geoIndexed?.dispose();
    unlit?.dispose();
    unlit2?.dispose();
    mapped?.dispose();
    tex4?.dispose();
    tex8?.dispose();
    msaa?.dispose();
    depthTarget?.dispose();
  }
};
document.body.dataset.backendMemoryCounts = "ready";
