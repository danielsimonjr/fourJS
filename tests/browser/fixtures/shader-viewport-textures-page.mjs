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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-viewport-textures-page.json" with { type: "json" };

const recorded = recordedPage(recording);
let r187;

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

function nativeGraph(build) {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = build(b);
  return b.graph();
}

function addDepthSubjects(nativeScene) {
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
  return { geo, nearMat, farMat };
}

const cases = [
  {
    op: "viewportTexture",
    native: (b) => shaderViewportTexture(b),
    sampler: SHADER_VIEWPORT_COLOR_SAMPLER,
  },
  {
    op: "ViewportTextureNode",
    native: (b) => shaderViewportTexture(b, shaderScreenUv(b)),
    sampler: SHADER_VIEWPORT_COLOR_SAMPLER,
  },
  {
    op: "viewportSharedTexture",
    native: (b) => shaderViewportSharedTexture(b),
    sampler: SHADER_VIEWPORT_SHARED_SAMPLER,
    shared: true,
  },
  {
    op: "ViewportSharedTextureNode",
    native: (b) => shaderViewportSharedTexture(b, shaderScreenUv(b)),
    sampler: SHADER_VIEWPORT_SHARED_SAMPLER,
    shared: true,
  },
  {
    op: "viewportMipTexture",
    native: (b) => shaderViewportMipTexture(b, undefined, b.constant(1)),
    sampler: SHADER_VIEWPORT_COLOR_SAMPLER,
    mip: true,
  },
  {
    op: "viewportOpaqueMipTexture",
    // r187 `viewportOpaqueMipTexture` samples the mipmap singleton and ignores
    // the level argument (`TextureNode.sample` only accepts uv).
    native: (b) => shaderViewportOpaqueMipTexture(b),
    sampler: SHADER_VIEWPORT_COLOR_SAMPLER,
    opaque: true,
  },
  {
    op: "viewportDepthTexture",
    native: (b) => {
      const depth = shaderViewportDepthTexture(b).swizzle("x");
      return b.vec4(depth, depth, depth, b.constant(1));
    },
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
    depth: true,
  },
];

async function compareCase(native, row, colorBytes, gate, gpu) {
  const output = new RenderTarget({ width: size, height: size, depth: false });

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
    const subjects = addDepthSubjects(scene);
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
    subjects.geo.dispose();
    subjects.nearMat.dispose();
    subjects.farMat.dispose();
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
  const expected = r187("pixels");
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
  depthSource?.dispose();
  nativeBinding?.dispose();
  return { op: row.op, mismatches, span: max - min };
}

window.viewportTexturesProbe = async (gpu) => {
  r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: false,
  });
  native.resize(size, size);
  const colorBytes = fillColor(size, size);
  const gate = new RenderTarget({ width: size, height: size, depth: false });
  const rows = [];
  try {
    for (const row of cases)
      rows.push(await compareCase(native, row, colorBytes, gate, gpu));
    return rows;
  } finally {
    gate.dispose();
    native.dispose();
  }
};

document.body.dataset.viewportTextures = "ready";
