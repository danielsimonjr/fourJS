import { BufferGeometry } from "@fourjs/geometry";
import {
  ShaderGraphBuilder,
  NodeMaterialBuilder,
  StandardMaterial,
  UnlitMaterial,
} from "@fourjs/materials";
import {
  COPY_EFFECT,
  Mesh,
  RenderTarget,
  Texture,
  TextureSliceTarget,
} from "@fourjs/render";
import {
  WebglRenderer,
  renderWebglTextureSlice,
  readWebglTextureSlice,
  registerEffectPipeline,
  registerStandardPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
  renderWebgpuTextureSlice,
  readWebgpuTextureSlice,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

import * as THREE from "three";

const rampColors = new Float32Array([1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0]);
function referenceCoverage() {
  const renderer = new THREE.WebGLRenderer();
  const target = new THREE.WebGLRenderTarget(16, 16, { samples: 4 });
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0], 3),
  );
  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    alphaToCoverage: true,
  });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(geometry, material));
  const maxima = [];
  for (const alpha of [0, 0.25, 0.5, 0.75, 1]) {
    material.opacity = alpha;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    const pixels = new Uint8Array(16 * 16 * 4);
    renderer.readRenderTargetPixels(target, 0, 0, 16, 16, pixels);
    maxima.push(Math.max(...pixels.filter((_, i) => i % 4 === 0)));
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(rampColors, 4));
  material.vertexColors = true;
  material.alphaTest = 0.52;
  material.needsUpdate = true;
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  const pixels = new Uint8Array(16 * 16 * 4);
  renderer.readRenderTargetPixels(target, 0, 0, 16, 16, pixels);
  const ramp = Array.from(pixels.filter((_, i) => i % 4 === 0));
  material.dispose();
  geometry.dispose();
  target.dispose();
  renderer.dispose();
  return { maxima, ramp };
}

async function probe(backend: "webgl" | "webgpu") {
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  registerEffectPipeline();
  registerStandardPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const one = new RenderTarget({ width: 16, height: 16 }),
    four = new RenderTarget({
      width: 16,
      height: 16,
      samples: 4,
      stencil: true,
    }),
    copied = new RenderTarget({
      width: 16,
      height: 16,
      samples: 4,
      depth: false,
    });
  const geometry = new BufferGeometry({
      positions: new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0]),
    }),
    material = new UnlitMaterial({ color: [1, 1, 1, 1] });
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    });
  camera.position.z = 2;
  scene.add(camera, new Mesh(geometry, material));
  resolveWorldTransforms(scene);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const read = async (target: RenderTarget) =>
    Array.from(new Uint8Array(await renderer.readPixels(target))).filter(
      (_, i) => i % 4 === 0,
    );
  try {
    renderer.render(scene, [view], undefined, one);
    renderer.render(scene, [view], undefined, four);
    const binary = await read(one),
      antialiased = await read(four);
    renderer.renderEffect({
      kind: "effect",
      source: four.colorTexture,
      target: copied,
      effect: COPY_EFFECT,
    });
    const copy = await read(copied);
    renderer.render(
      new Scene(),
      [{ ...view, x: 0, y: 0, width: 0.25, height: 1 }],
      undefined,
      copied,
    );
    const partial = await read(copied);
    const screen = new ShaderGraphBuilder("screen");
    screen.output.color = screen.sampler("source");
    renderer.renderEffect({
      kind: "effect",
      source: four.colorTexture,
      target: copied,
      effect: { kind: "graph", graph: screen.graph() },
    });
    const graphCopy = await read(copied);
    const node = new NodeMaterialBuilder();
    node.output.color = node.vec4(1, 1, 1, 1);
    const nodeMaterial = node.build();
    const shaderScene = new Scene();
    shaderScene.add(new Mesh(geometry, nodeMaterial));
    renderer.render(shaderScene, [view], undefined, copied);
    const nodeEdge = await read(copied);
    nodeMaterial.dispose();
    const texture = new Texture({
      width: 32,
      height: 32,
      dimension: "array",
      depth: 2,
      mipmaps: true,
      filter: "nearest",
    });
    const slice = new TextureSliceTarget(
      { texture, layer: 1, mipLevel: 1 },
      { samples: 4 },
    );
    let layer: number[], neighbor: number[];
    try {
      if (renderer instanceof WebglRenderer) {
        renderWebglTextureSlice(renderer, scene, [view], slice);
        layer = Array.from(
          new Uint8Array(readWebglTextureSlice(renderer, slice.slice)),
        );
        neighbor = Array.from(
          new Uint8Array(
            readWebglTextureSlice(renderer, { texture, layer: 0, mipLevel: 1 }),
          ),
        );
      } else {
        renderWebgpuTextureSlice(renderer, scene, [view], slice);
        layer = Array.from(
          new Uint8Array(await readWebgpuTextureSlice(renderer, slice.slice)),
        );
        neighbor = Array.from(
          new Uint8Array(
            await readWebgpuTextureSlice(renderer, {
              texture,
              layer: 0,
              mipLevel: 1,
            }),
          ),
        );
      }
    } finally {
      slice.dispose();
      texture.dispose();
    }
    const coverage: number[] = [];
    material.alphaToCoverage = true;
    for (const alpha of [0, 0.25, 0.5, 0.75, 1]) {
      material.opacity = alpha;
      renderer.render(scene, [view], undefined, four);
      coverage.push(Math.max(...(await read(four))));
    }
    material.opacity = 0;
    renderer.render(scene, [view], undefined, one);
    const singleSample = Math.max(...(await read(one)));
    material.alphaToCoverage = false;
    renderer.render(scene, [view], undefined, four);
    const disabled = Math.max(...(await read(four)));
    material.opacity = 1;
    const cutout = new StandardMaterial({
      unlit: true,
      alphaCutoff: 0.52,
      vertexColors: true,
      alphaToCoverage: true,
    });
    geometry.colors = rampColors;
    const cutoutScene = new Scene();
    cutoutScene.add(new Mesh(geometry, cutout));
    renderer.render(cutoutScene, [view], undefined, four);
    const ramp = await read(four);
    cutout.dispose();
    four.resize(8, 8);
    renderer.render(scene, [view], undefined, four);
    const resized = await read(four);
    return {
      coverage,
      referenceCoverage: referenceCoverage(),
      ramp,
      singleSample,
      disabled,
      graphCopy,
      nodeEdge,
      binary,
      antialiased,
      copy,
      partial,
      resized,
      layer: layer.filter((_, i) => i % 4 === 0),
      neighbor: neighbor.some(Boolean),
      limit: renderer.capabilities.maxSamples,
    };
  } finally {
    one.dispose();
    four.dispose();
    copied.dispose();
    geometry.dispose();
    material.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    probeMultisample: typeof probe;
  }
}
window.probeMultisample = probe;
document.body.dataset["msaa"] = "ready";
