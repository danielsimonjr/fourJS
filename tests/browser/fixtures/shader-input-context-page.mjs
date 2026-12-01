import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  ShaderFunction,
  mergeShaderInputContexts,
  overrideShaderInputs,
} from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  context,
  Fn,
  mergeContext,
  overrideNode,
  overrideNodes,
  texture,
  uniform,
  vec2,
  vec4,
} from "three/tsl";

function sampleContext(mode, map, refMap, refPhase) {
  const b = new NodeMaterialBuilder();
  const uv = b.vec2(b.uniform("phase", "float"), 0.5);
  const under = b.withDefaultTextureUv(uv, () => b.texture(map));
  const outside = b.texture(map, [0.75, 0.5]);
  b.output.color = b.vec4(
    under.swizzle("x"),
    outside.swizzle("x"),
    under.swizzle("z"),
    1,
  );
  const override = { getUV: () => vec2(refPhase, 0.5) };
  const input = texture(refMap);
  const wrapped =
    mode === "context"
      ? context(input, override)
      : new T.ContextNode(input, override);
  const sibling = texture(refMap, vec2(0.75, 0.5));
  return [b.build(), vec4(wrapped.r, sibling.r, wrapped.b, 1)];
}

function overrideExpression(mode, refPhase) {
  const source = new NodeMaterialBuilder();
  const x = source.constant(16 / 255),
    y = source.constant(24 / 255),
    sum = x.add(y);
  source.output.color = source.vec4(sum, x, y, 1);
  const graph = source.graph();
  const b = new NodeMaterialBuilder();
  const phase = b.uniform("phase", "float");
  const rx = uniform(16 / 255),
    ry = uniform(24 / 255),
    rsum = rx.add(ry);
  const original = vec4(rsum, rx, ry, 1);
  const replacements = new Map();
  let reference;
  if (mode === "overrideNode") {
    const originalX = overrideShaderInputs(b, graph, x.nodeId, new Map());
    replacements.set(x.nodeId, originalX.add(phase));
    reference = overrideNode(rx, () => rx.add(refPhase), original);
  } else if (mode === "overrideNodes") {
    replacements.set(x.nodeId, phase);
    replacements.set(y.nodeId, phase.multiply(0.5));
    reference = overrideNodes(
      [
        [rx, refPhase],
        [ry, () => refPhase.mul(0.5)],
      ],
      original,
      "fragment",
    );
  } else {
    replacements.set(sum.nodeId, phase.multiply(2));
    reference = new T.OverrideContextNode(
      new Map([[rsum, () => refPhase.mul(2)]]),
      original,
    );
  }
  b.output.color = overrideShaderInputs(b, graph, graph.color, replacements);
  return [b.build(), reference];
}

function layeredArguments(refPhase) {
  const definition = new NodeMaterialBuilder();
  const left = definition.uniform("left", "float"),
    right = definition.uniform("right", "float");
  const result = left.add(right.multiply(2));
  definition.output.color = definition.vec4(result, 0, 0, 1);
  const blend = new ShaderFunction({
    name: "blend",
    parameters: ["left", "right"],
    graph: definition.graph(),
    result: result.nodeId,
  });
  const source = new NodeMaterialBuilder(),
    x = source.constant(0.1),
    y = source.constant(0.2);
  source.output.color = source.vec4(
    blend.call(source, { right: y, left: x }),
    x,
    y,
    1,
  );
  const graph = source.graph(),
    b = new NodeMaterialBuilder(),
    phase = b.uniform("phase", "float");
  const scope = mergeShaderInputContexts(
    {
      overrides: new Map([
        [x.nodeId, phase],
        [y.nodeId, b.constant(1)],
      ]),
    },
    { overrides: new Map([[y.nodeId, phase.multiply(0.5)]]) },
  );
  b.output.color = overrideShaderInputs(b, graph, graph.color, scope);
  const refBlend = Fn(({ left, right }) => left.add(right.mul(2)));
  const rx = uniform(0.1),
    ry = uniform(0.2);
  const refScope = mergeContext(
    {
      overrideNodes: new Map([
        [rx, () => refPhase],
        [ry, () => 1],
      ]),
    },
    { overrideNodes: new Map([[ry, () => refPhase.mul(0.5)]]) },
  );
  const original = vec4(refBlend({ right: ry, left: rx }), rx, ry, 1);
  return [
    b.build(),
    new T.OverrideContextNode(refScope.overrideNodes, original),
  ];
}

window.shaderInputContextProbe = async (gpu, utilities = false) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new T.WebGPURenderer({ forceWebGL: !gpu });
  const target = new RenderTarget({ width: 1, height: 1 }),
    rt = new T.RenderTarget(1, 1);
  const geo = planeGeometry({ width: 2, height: 2 }),
    rg = new T.PlaneGeometry(2, 2);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  const rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 2;
  const data = Uint8Array.of(32, 40, 80, 255, 160, 88, 224, 255);
  const map = new Texture({
    width: 2,
    height: 1,
    data,
    filter: "nearest",
    mipmaps: false,
  });
  const refMap = new T.DataTexture(data, 2, 1);
  refMap.needsUpdate = true;
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await ref.init();
    ref.setRenderTarget(rt);
    for (const mode of utilities
      ? ["layered"]
      : [
          "context",
          "ContextNode",
          "overrideNode",
          "overrideNodes",
          "OverrideContextNode",
        ]) {
      const scope = mode === "context" || mode === "ContextNode";
      const refPhase = uniform(0);
      const [material, refOutput] = utilities
        ? layeredArguments(refPhase)
        : scope
          ? sampleContext(mode, map, refMap, refPhase)
          : overrideExpression(mode, refPhase);
      const rm = new T.MeshBasicNodeMaterial();
      rm.fragmentNode = refOutput;
      const scene = new Scene(),
        referenceScene = new T.Scene();
      scene.add(new Mesh(geo, material));
      referenceScene.add(new T.Mesh(rg, rm));
      try {
        resolveWorldTransforms(scene);
        for (const pass of [0, 1]) {
          const n = 32 * (pass + 1);
          const value = scope ? (pass ? 0.75 : 0.25) : n / 255;
          material.setUniform("phase", value);
          refPhase.value = value;
          native.render(
            scene,
            [createFullscreenViewport(camera)],
            undefined,
            target,
          );
          ref.render(referenceScene, rc);
          const expected = utilities
            ? [n * 2, n, n / 2, 255]
            : scope
              ? [pass ? 160 : 32, 160, pass ? 224 : 80, 255]
              : mode === "overrideNode"
                ? [n + 40, n + 16, 24, 255]
                : mode === "overrideNodes"
                  ? [n * 1.5, n, n / 2, 255]
                  : [n * 2, 16, 24, 255];
          const actual = new Uint8Array(await native.readPixels(target));
          const reference = await ref.readRenderTargetPixelsAsync(
            rt,
            0,
            0,
            1,
            1,
          );
          rows.push({
            mode,
            pass,
            actual: [...actual].slice(0, 4),
            reference: [...reference].slice(0, 4),
            expected,
          });
        }
      } finally {
        material.dispose();
        rm.dispose();
      }
    }
    return rows;
  } finally {
    for (const item of [geo, rg, target, rt, map, refMap, native])
      item.dispose();
    await ref.dispose();
  }
};
document.body.dataset.shaderInputContext = "ready";
