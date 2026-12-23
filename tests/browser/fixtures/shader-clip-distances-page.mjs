import { planeGeometry } from "@fourjs/geometry";
import { applyShaderClipping, NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-clip-distances-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const width = 24,
  height = 12;

const eightPlanes = [
  [1, 0, 0, 0.8],
  [-1, 0, 0, 0.75],
  [0, 1, 0, 0.72],
  [0, -1, 0, 0.84],
  [1, 1, 0, 0.68],
  [-1, 1, 0, 0.83],
  [1, -1, 0, 0.71],
  [-1, -1, 0, 0.97],
];

async function initialize(renderer, gpu, omitClipDistances) {
  const canvas = document.createElement("canvas");
  const features = {
    available: false,
    enabled: false,
    hardware: false,
    fallback: false,
  };
  if (!gpu) {
    const gl = canvas.getContext("webgl2", { antialias: false });
    const extension = gl.getExtension.bind(gl);
    const shaderSource = gl.shaderSource.bind(gl);
    features.available = gl
      .getSupportedExtensions()
      .includes("WEBGL_clip_cull_distance");
    gl.getExtension = (name) => {
      if (name !== "WEBGL_clip_cull_distance") return extension(name);
      const ext = omitClipDistances ? null : extension(name);
      features.enabled = !!ext;
      return ext;
    };
    gl.shaderSource = (shader, source) => {
      features.hardware ||= source.includes("out float gl_ClipDistance[");
      features.fallback ||= source.includes("any(lessThan(v_clip0");
      shaderSource(shader, source);
    };
    features.checkState = () => {
      if (features.enabled)
        for (let i = 0; i < 8; i++)
          if (gl.isEnabled(0x3000 + i))
            throw Error("Clip distance leaked from the draw");
    };
    await renderer.initialize({ canvas });
    return features;
  }
  const provider = navigator.gpu;
  const own = Object.getOwnPropertyDescriptor(provider, "requestAdapter");
  const requestAdapter = provider.requestAdapter.bind(provider);
  Object.defineProperty(provider, "requestAdapter", {
    configurable: true,
    value: async (...args) => {
      const adapter = await requestAdapter(...args);
      const allowed = new Set(adapter.features);
      features.available = allowed.has("clip-distances");
      if (omitClipDistances) allowed.delete("clip-distances");
      return {
        features: allowed,
        limits: adapter.limits,
        requestDevice: async (descriptor) => {
          const device = await adapter.requestDevice(descriptor);
          features.enabled = device.features.has("clip-distances");
          const createModule = device.createShaderModule.bind(device);
          Object.defineProperty(device, "createShaderModule", {
            configurable: true,
            value: (module) => {
              features.hardware ||= module.code.includes(
                "@builtin(clip_distances)",
              );
              features.fallback ||= module.code.includes("any(input.clip0");
              return createModule(module);
            },
          });
          return device;
        },
      };
    },
  });
  try {
    await renderer.initialize({ canvas });
  } finally {
    if (own) Object.defineProperty(provider, "requestAdapter", own);
    else delete provider.requestAdapter;
  }
  return features;
}

window.shaderClipProbe = async (gpu, omitClipDistances) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const features = await initialize(renderer, gpu, omitClipDistances);
  const target = new RenderTarget({ width, height });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const geometry = planeGeometry({ width: 2.8, height: 2.8 });
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1],
  };
  const rows = [];
  try {
    for (const mode of ["fragment", "constructor", "hardware", "alpha"]) {
      for (const [name, union, intersection] of [
        ["empty", [], []],
        ["one", [[1, 0, 0, 0.021]], []],
        [
          "mixed",
          [
            [1, 0, 0, 0.62],
            [0, 1, 0, 0.72],
          ],
          [
            [-1, 0, 0, 0.07],
            [0, -1, 0, 0.16],
          ],
        ],
        ["eight", eightPlanes, []],
        ["nine", [...eightPlanes, [0.9, 0.25, 0, 0.4]], []],
      ]) {
        const builder = new NodeMaterialBuilder();
        const world = builder
          .modelMatrix()
          .multiply(builder.vec4(builder.attribute("position"), 1))
          .swizzle("xyz");
        const pixel = builder.builtin("fragmentCoordinate");
        const axis = builder.uniform("pixelAxis", "float");
        builder.output.color = builder.vec4(
          axis
            .compare(">", 0)
            .choose(
              pixel.swizzle("y").divide(height),
              pixel.swizzle("x").divide(width),
            ),
          builder.builtin("fragmentDepth"),
          builder.builtin("frontFacing"),
          1,
        );
        const planeInputs = (data, prefix) =>
          data.map((_, i) => builder.uniform(prefix + i, "vec4"));
        applyShaderClipping(builder, world, {
          union: planeInputs(union, "u"),
          intersection: planeInputs(intersection, "i"),
          mode: mode === "constructor" ? "fragment" : mode,
        });
        const mat = builder.build({ side: "double" });
        const scene = new Scene();
        const mesh = new Mesh(geometry, mat);
        scene.add(mesh);
        try {
          for (const phase of [0, 1]) {
            mat.setUniform("pixelAxis", phase);
            const shift = (planes) =>
              planes.map(([x, y, z, w], i) => [
                x,
                y,
                z,
                w + (phase ? (i % 2 ? -0.17 : 0.14) : 0),
              ]);
            const u = shift(union),
              ix = shift(intersection);
            u.forEach((p, i) => mat.setUniform("u" + i, p));
            ix.forEach((p, i) => mat.setUniform("i" + i, p));
            mesh.rotation.setFromAxisAngle(
              { x: 0, y: 1, z: 0 },
              phase ? Math.PI : 0,
            );
            mesh.position.z = phase ? -0.61 : 0.13;
            resolveWorldTransforms(scene);
            renderer.render(scene, [view], undefined, target);
            features.checkState?.();
            const actual = new Uint8Array(await renderer.readPixels(target));
            const expected = r187("frame");
            let mismatch = null,
              maxError = 0,
              visible = 0,
              edges = 0;
            for (let i = 0; i < actual.length; i += 4) {
              if (expected[i]) visible++;
              if (expected[i + 3] > 0 && expected[i + 3] < 255) edges++;
              for (let c = 0; c < 4; c++) {
                const error = Math.abs(actual[i + c] - expected[i + c]);
                if (error > maxError) {
                  maxError = error;
                  mismatch = {
                    x: (i / 4) % width,
                    y: Math.floor(i / 4 / width),
                    actual: [...actual.slice(i, i + 4)],
                    expected: [...expected.slice(i, i + 4)],
                  };
                }
              }
            }
            rows.push({
              mode,
              name,
              phase,
              visible,
              edges,
              maxError,
              mismatch,
            });
          }
        } finally {
          mat.dispose();
        }
      }
    }
  } finally {
    geometry.dispose();
    target.dispose();
    renderer.dispose();
  }
  delete features.checkState;
  return { features, rows };
};
document.body.dataset.shaderClip = "ready";
