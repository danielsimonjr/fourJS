import {
  ShaderGraphBuilder,
  SHADER_VIEWPORT_COLOR_SAMPLER,
  SHADER_VIEWPORT_SHARED_SAMPLER,
  shaderScreenUv,
  shaderViewportDepthTexture,
  shaderViewportMipTexture,
  shaderViewportOpaqueMipTexture,
  shaderViewportSharedTexture,
  shaderViewportTexture,
} from "@fourjs/materials";
import { RenderTarget, Texture } from "@fourjs/render";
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
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  ViewportDepthTextureNode,
  ViewportSharedTextureNode,
  ViewportTextureNode,
  screenUV,
  texture,
  uniform,
  vec4,
  viewportDepthTexture,
  viewportMipTexture,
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

function referenceFramebuffer(mip = false) {
  const tex = new T.FramebufferTexture(size, size);
  tex.minFilter = mip ? T.LinearMipmapLinearFilter : T.LinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.generateMipmaps = mip;
  return tex;
}

async function primeColorFramebuffer(ref, colorBytes) {
  const prime = new T.RenderTarget(size, size);
  const map = referenceColorTexture(colorBytes);
  const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  cam.position.z = 1;
  const scene = new T.Scene();
  const mesh = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.MeshBasicMaterial({ map }),
  );
  scene.add(mesh);
  ref.setRenderTarget(prime);
  ref.render(scene, cam);
  ref.setRenderTarget(null);
  map.dispose();
  mesh.geometry.dispose();
  mesh.material.dispose();
  return prime;
}

async function warmReferenceNode(ref, prime, buildNode) {
  ref.setRenderTarget(prime);
  const node = buildNode();
  if (node.updateBefore) await node.updateBefore({ renderer: ref });
  ref.setRenderTarget(null);
  return node;
}

function nativeGraph(build) {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = build(b);
  return b.graph();
}

async function paintDepthTarget(native, target) {
  const scene = new Scene(),
    camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 2,
      aspect: 1,
      near: 0.25,
      far: 8,
    });
  camera.position.set(0, 0, 3);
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
    target,
  );
}

const cases = [
  {
    op: "viewportTexture",
    native: (b) => shaderViewportTexture(b),
    r187: (tex) => viewportTexture(screenUV, null, tex),
    fragment: (node) => vec4(node, 1),
    sampler: SHADER_VIEWPORT_COLOR_SAMPLER,
  },
  {
    op: "ViewportTextureNode",
    native: (b) => shaderViewportTexture(b, shaderScreenUv(b)),
    r187: (tex) => new ViewportTextureNode(screenUV, null, tex),
    fragment: (node) => vec4(texture(node), 1),
    sampler: SHADER_VIEWPORT_COLOR_SAMPLER,
  },
  {
    op: "viewportSharedTexture",
    native: (b) => shaderViewportSharedTexture(b),
    r187: () => viewportSharedTexture(screenUV),
    fragment: (node) => vec4(node, 1),
    sampler: SHADER_VIEWPORT_SHARED_SAMPLER,
    shared: true,
  },
  {
    op: "ViewportSharedTextureNode",
    native: (b) => shaderViewportSharedTexture(b, shaderScreenUv(b)),
    r187: () => new ViewportSharedTextureNode(screenUV),
    fragment: (node) => vec4(texture(node), 1),
    sampler: SHADER_VIEWPORT_SHARED_SAMPLER,
    shared: true,
  },
  {
    op: "viewportMipTexture",
    native: (b) => shaderViewportMipTexture(b, undefined, b.constant(1)),
    r187: (tex) => viewportMipTexture(screenUV, uniform(1), tex),
    fragment: (node) => vec4(node, 1),
    sampler: SHADER_VIEWPORT_COLOR_SAMPLER,
    mip: true,
  },
  {
    op: "viewportOpaqueMipTexture",
    native: (b) =>
      shaderViewportOpaqueMipTexture(b, shaderScreenUv(b), b.constant(1)),
    r187: (tex) => viewportMipTexture(screenUV, uniform(1), tex),
    fragment: (node) => vec4(node, 1),
    sampler: SHADER_VIEWPORT_COLOR_SAMPLER,
    mip: true,
    opaque: true,
  },
  {
    op: "viewportDepthTexture",
    native: (b) => {
      const depth = shaderViewportDepthTexture(b).swizzle("x");
      return b.vec4(depth, depth, depth, b.constant(1));
    },
    r187: (tex) => viewportDepthTexture(screenUV, null, tex),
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
    r187: (tex) => new ViewportDepthTextureNode(screenUV, null, tex),
    fragment: (node) =>
      vec4(texture(node).r, texture(node).r, texture(node).r, 1),
    depth: true,
  },
];

async function compareCase(native, ref, row, colorBytes) {
  const output = new RenderTarget({ width: size, height: size, depth: false });
  const refOutput = new T.RenderTarget(size, size);
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  camera.position.z = 1;
  const quad = new T.PlaneGeometry(2, 2),
    mesh = new T.Mesh(quad);
  scene.add(mesh);
  const shader = new T.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });

  let refBinding = null;
  let nativeBinding = null;
  let prime = null;
  let effect;
  if (row.depth) {
    const depthSource = new RenderTarget({
      width: size,
      height: size,
      depth: true,
      depthTexture: true,
    });
    await paintDepthTarget(native, depthSource);
    const depthSourceRef = new T.RenderTarget(size, size, {
      depthTexture: new T.DepthTexture(size, size),
      depthBuffer: true,
    });
    const depthCamera = new T.PerspectiveCamera(90, 1, 0.25, 8);
    depthCamera.position.set(0, 0, 3);
    ref.setRenderTarget(depthSourceRef);
    ref.clear();
    ref.render(new T.Scene(), depthCamera);
    ref.setRenderTarget(null);
    refBinding = depthSourceRef.depthTexture;
    prime = depthSourceRef;
    nativeBinding = depthSource;
    effect = {
      kind: "graph",
      graph: nativeGraph((b) => row.native(b)),
      sourceDepth: true,
    };
    native.renderEffect({
      kind: "effect",
      source: depthSource.colorTexture,
      target: output,
      effect,
    });
    depthSource.dispose();
    depthSourceRef.dispose();
  } else {
    nativeBinding = nativeColorTexture(colorBytes, row.mip);
    refBinding = referenceFramebuffer(row.mip);
    prime = await primeColorFramebuffer(ref, colorBytes);
    effect = {
      kind: "graph",
      graph: nativeGraph((b) => row.native(b)),
      textures: {
        [row.sampler]: nativeBinding,
      },
    };
    native.renderEffect({
      kind: "effect",
      source: nativeBinding,
      target: output,
      effect,
    });
  }

  const warmed = await warmReferenceNode(ref, prime, () =>
    row.shared && !row.depth ? row.r187() : row.r187(refBinding),
  );
  shader.fragmentNode = row.fragment(warmed);
  shader.needsUpdate = true;
  ref.setRenderTarget(refOutput);
  mesh.material = shader;
  ref.render(scene, camera);

  const actual = [...new Uint8Array(await native.readPixels(output))];
  const expected = Array.from(
    await ref.readRenderTargetPixelsAsync(refOutput, 0, 0, size, size),
  );
  let mismatches = 0;
  for (let i = 0; i < actual.length; i++) {
    const tol = row.depth ? 6 : row.mip ? 4 : 2;
    if (Math.abs(actual[i] - expected[i]) > tol) mismatches++;
  }

  output.dispose();
  refOutput.dispose();
  quad.dispose();
  shader.dispose();
  if (prime && !row.depth) prime.dispose();
  if (row.depth && prime) prime.dispose();
  if (!row.depth) {
    nativeBinding.dispose();
    refBinding.dispose();
  }
  return { op: row.op, mismatches };
}

window.viewportTexturesProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  native.resize(size, size);
  ref.setSize(size, size);
  const colorBytes = fillColor(size, size);
  const rows = [];
  try {
    for (const row of cases)
      rows.push(await compareCase(native, ref, row, colorBytes));
    return rows;
  } finally {
    native.dispose();
    await ref.dispose();
  }
};

document.body.dataset.viewportTextures = "ready";
