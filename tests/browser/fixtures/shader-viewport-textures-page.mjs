import { planeGeometry } from "@fourjs/geometry";
import {
  ShaderGraphBuilder,
  SHADER_VIEWPORT_COLOR_SAMPLER,
  SHADER_VIEWPORT_SHARED_SAMPLER,
  UnlitMaterial,
  shaderScreenUv,
  shaderViewportDepthTexture,
  shaderViewportMipTexture,
  shaderViewportOpaqueMipTexture,
  shaderViewportSharedTexture,
  shaderViewportTexture,
} from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  ViewportDepthTextureNode,
  ViewportSharedTextureNode,
  ViewportTextureNode,
  screenUV,
  uniform,
  vec4,
  viewportDepthTexture,
  viewportMipTexture,
  viewportOpaqueMipTexture,
  viewportSharedTexture,
  viewportTexture,
} from "three/tsl";

const size = 8;

function fillColor(width, height) {
  const bytes = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      bytes[i] = Math.round((x / (width - 1)) * 200 + 30);
      bytes[i + 1] = Math.round((y / (height - 1)) * 180 + 40);
      bytes[i + 2] = 90;
      bytes[i + 3] = 255;
    }
  return bytes;
}

function nativeColorTexture(bytes, mip = false) {
  return new Texture({
    width: size,
    height: size,
    data: bytes,
    format: "rgba8unorm",
    colorSpace: "linear",
    role: "data",
    mipmaps: mip,
    minFilter: mip ? "linear-mipmap-linear" : "linear",
  });
}

function referenceColorTexture(bytes, mip = false) {
  const tex = new T.DataTexture(bytes, size, size);
  tex.minFilter = mip ? T.LinearMipmapLinearFilter : T.LinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.generateMipmaps = mip;
  tex.needsUpdate = true;
  return tex;
}

function drawGradient(ref, target, colorBytes, mip) {
  const map = referenceColorTexture(colorBytes, mip);
  const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  cam.position.z = 1;
  const scene = new T.Scene();
  const mesh = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.MeshBasicMaterial({ map }),
  );
  scene.add(mesh);
  ref.autoClear = true;
  ref.setRenderTarget(target);
  ref.render(scene, cam);
  map.dispose();
  mesh.geometry.dispose();
  mesh.material.dispose();
}

function nativeGraph(build) {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = build(b);
  return b.graph();
}

function addDepthSubjects(nativeScene, refScene) {
  const geo = planeGeometry({ width: 1.4, height: 2.4 });
  const nearMat = new UnlitMaterial({
    color: [1, 0.2, 0.2, 1],
    side: "double",
  });
  const farMat = new UnlitMaterial({
    color: [0.2, 0.35, 1, 1],
    side: "double",
  });
  const near = new Mesh(geo, nearMat);
  const far = new Mesh(geo, farMat);
  near.position.set(-0.55, 0, -1.6);
  far.position.set(0.55, 0, -4);
  nativeScene.add(near);
  nativeScene.add(far);
  const tg = new T.PlaneGeometry(1.4, 2.4);
  const nearR = new T.Mesh(
    tg,
    new T.MeshBasicMaterial({ color: 0xff3333, side: T.DoubleSide }),
  );
  const farR = new T.Mesh(
    tg,
    new T.MeshBasicMaterial({ color: 0x3359ff, side: T.DoubleSide }),
  );
  nearR.position.set(-0.55, 0, -1.6);
  farR.position.set(0.55, 0, -4);
  refScene.add(nearR);
  refScene.add(farR);
  return { geo, nearMat, farMat, tg, nearR, farR };
}

const cases = [
  {
    op: "viewportTexture",
    native: (b) => shaderViewportTexture(b),
    r187: () => viewportTexture(screenUV),
    fragment: (node) => node,
    sampler: SHADER_VIEWPORT_COLOR_SAMPLER,
  },
  {
    op: "ViewportTextureNode",
    native: (b) => shaderViewportTexture(b, shaderScreenUv(b)),
    r187: () => new ViewportTextureNode(screenUV),
    fragment: (node) => node,
    sampler: SHADER_VIEWPORT_COLOR_SAMPLER,
  },
  {
    op: "viewportSharedTexture",
    native: (b) => shaderViewportSharedTexture(b),
    r187: () => viewportSharedTexture(screenUV),
    fragment: (node) => node,
    sampler: SHADER_VIEWPORT_SHARED_SAMPLER,
    shared: true,
  },
  {
    op: "ViewportSharedTextureNode",
    native: (b) => shaderViewportSharedTexture(b, shaderScreenUv(b)),
    r187: () => new ViewportSharedTextureNode(screenUV),
    fragment: (node) => node,
    sampler: SHADER_VIEWPORT_SHARED_SAMPLER,
    shared: true,
  },
  {
    op: "viewportMipTexture",
    native: (b) => shaderViewportMipTexture(b, undefined, b.constant(1)),
    r187: () => viewportMipTexture(screenUV, uniform(1)),
    fragment: (node) => node,
    sampler: SHADER_VIEWPORT_COLOR_SAMPLER,
    mip: true,
  },
  {
    op: "viewportOpaqueMipTexture",
    // r187 `viewportOpaqueMipTexture` samples the mipmap singleton and ignores
    // the level argument (`TextureNode.sample` only accepts uv).
    native: (b) => shaderViewportOpaqueMipTexture(b),
    r187: () => viewportOpaqueMipTexture(screenUV),
    fragment: (node) => node,
    sampler: SHADER_VIEWPORT_COLOR_SAMPLER,
    opaque: true,
  },
  {
    op: "viewportDepthTexture",
    native: (b) => {
      const depth = shaderViewportDepthTexture(b).swizzle("x");
      return b.vec4(depth, depth, depth, b.constant(1));
    },
    r187: () => viewportDepthTexture(screenUV),
    fragment: (node) => vec4(node.r, node.r, node.r, 1),
    depth: true,
  },
  {
    op: "ViewportDepthTextureNode",
    native: (b) => {
      const depth = shaderViewportDepthTexture(b, shaderScreenUv(b)).swizzle(
        "x",
      );
      return b.vec4(depth, depth, depth, b.constant(1));
    },
    r187: () => new ViewportDepthTextureNode(screenUV),
    fragment: (node) => vec4(node.r, node.r, node.r, 1),
    depth: true,
  },
];

async function compareCase(native, ref, row, colorBytes, gate, gpu) {
  const output = new RenderTarget({ width: size, height: size, depth: false });
  const refOutput = new T.RenderTarget(size, size, {
    depthBuffer: true,
    depthTexture: new T.DepthTexture(size, size),
  });
  const sampleScene = new T.Scene();
  const sampleCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  sampleCamera.position.z = 1;
  const quad = new T.PlaneGeometry(2, 2);
  const mesh = new T.Mesh(quad);
  sampleScene.add(mesh);
  const shader = new T.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });

  let nativeBinding = null;
  let depthSource = null;
  if (row.depth) {
    depthSource = new RenderTarget({
      width: size,
      height: size,
      depth: true,
      depthTexture: true,
    });
    const scene = new Scene();
    const camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 2,
      aspect: 1,
      near: 0.5,
      far: 8,
    });
    const refScene = new T.Scene();
    const subjects = addDepthSubjects(scene, refScene);
    resolveWorldTransforms(scene);
    native.render(
      scene,
      [
        {
          ...createFullscreenViewport(camera),
          clearColor: [0, 0, 0, 1],
          clearDepth: 1,
        },
      ],
      undefined,
      depthSource,
    );
    const depthCamera = new T.PerspectiveCamera(90, 1, 0.5, 8);
    ref.autoClear = true;
    ref.setRenderTarget(refOutput);
    ref.clear();
    ref.render(refScene, depthCamera);
    subjects.geo.dispose();
    subjects.nearMat.dispose();
    subjects.farMat.dispose();
    subjects.tg.dispose();
    subjects.nearR.material.dispose();
    subjects.farR.material.dispose();
    native.renderEffect({
      kind: "effect",
      source: depthSource.colorTexture,
      target: output,
      effect: {
        kind: "graph",
        graph: nativeGraph((b) => row.native(b)),
        sourceDepth: true,
      },
    });
  } else {
    nativeBinding = nativeColorTexture(colorBytes, row.mip === true);
    drawGradient(ref, refOutput, colorBytes, row.mip === true);
    // renderEffect skips a pass whose source is not a render-target texture.
    // The sampled image is the named attachment; the gate only opens the pass.
    native.renderEffect({
      kind: "effect",
      source: gate.colorTexture,
      target: output,
      effect: {
        kind: "graph",
        graph: nativeGraph((b) => row.native(b)),
        textures: { [row.sampler]: nativeBinding },
      },
    });
  }

  shader.fragmentNode = row.fragment(row.r187());
  shader.needsUpdate = true;
  mesh.material = shader;
  ref.autoClear = false;
  ref.setRenderTarget(refOutput);
  ref.render(sampleScene, sampleCamera);
  ref.autoClear = true;
  ref.setRenderTarget(null);

  // WebGL readPixels is bottom-up. WebGPU readPixels and the r187 readback
  // used here are top-down, so only the WebGL buffer is flipped before compare.
  const raw = new Uint8Array(await native.readPixels(output));
  const ordered = gpu ? raw : new Uint8Array(raw.length);
  if (!gpu) {
    const stride = size * 4;
    for (let y = 0; y < size; y++) {
      ordered.set(
        raw.subarray((size - 1 - y) * stride, (size - y) * stride),
        y * stride,
      );
    }
  }
  const actual = [...ordered];
  const expected = Array.from(
    await ref.readRenderTargetPixelsAsync(refOutput, 0, 0, size, size),
  );
  let mismatches = 0;
  let min = 255;
  let max = 0;
  for (let i = 0; i < actual.length; i++) {
    const tol = row.depth ? 6 : row.mip ? 4 : 2;
    if (Math.abs(actual[i] - expected[i]) > tol) mismatches++;
    if (i % 4 === 0) {
      if (actual[i] < min) min = actual[i];
      if (actual[i] > max) max = actual[i];
    }
  }

  output.dispose();
  refOutput.dispose();
  quad.dispose();
  shader.dispose();
  depthSource?.dispose();
  nativeBinding?.dispose();
  return { op: row.op, mismatches, span: max - min };
}

window.viewportTexturesProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: false,
  });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  native.resize(size, size);
  ref.setSize(size, size);
  const colorBytes = fillColor(size, size);
  const gate = new RenderTarget({ width: size, height: size, depth: false });
  const rows = [];
  try {
    for (const row of cases)
      rows.push(await compareCase(native, ref, row, colorBytes, gate, gpu));
    return rows;
  } finally {
    gate.dispose();
    native.dispose();
    await ref.dispose();
  }
};

document.body.dataset.viewportTextures = "ready";
