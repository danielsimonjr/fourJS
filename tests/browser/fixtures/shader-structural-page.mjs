import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  ShaderStructType,
  shaderArrayElementNode,
  shaderConvertNode,
  shaderFlipNode,
  shaderJoinNode,
  shaderMemberNode,
  shaderSetNode,
  shaderSplitNode,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  ArrayElementNode,
  ConvertNode,
  FlipNode,
  JoinNode,
  MemberNode,
  SetNode,
  SplitNode,
  float,
  struct,
  uniformArray,
  vec2,
  vec3,
  vec4,
} from "three/tsl";

/** Individual r187 structural class exercised by each named comparison row. */
const caseRows = [
  {
    name: "ArrayElementNode",
    expected: [0.45, 0.55, 0.65, 1],
    native: (b) =>
      shaderArrayElementNode(
        b,
        [
          b.vec4(0.1, 0.2, 0.3, 1),
          b.vec4(0.45, 0.55, 0.65, 1),
          b.vec4(0.8, 0.7, 0.6, 1),
        ],
        b.constant(1),
      ),
    reference: () => {
      const table = uniformArray(
        [
          new T.Vector4(0.1, 0.2, 0.3, 1),
          new T.Vector4(0.45, 0.55, 0.65, 1),
          new T.Vector4(0.8, 0.7, 0.6, 1),
        ],
        "vec4",
      );
      return vec4(new ArrayElementNode(table, float(1)), 1);
    },
  },
  {
    name: "ConvertNode",
    expected: [0.3, 0.6, 0.9, 0.5],
    native: (b) => {
      const source = b.vec4(0.3, 0.6, 0.9, 0.5);
      return b.vec4(
        shaderConvertNode(b, source, "vec3|color"),
        b.constant(0.5),
      );
    },
    reference: () => {
      const source = vec4(0.3, 0.6, 0.9, 0.5);
      return vec4(new ConvertNode(source, "vec3|color"), 0.5);
    },
  },
  {
    name: "FlipNode",
    expected: [0.8, 0.4, 0.4, 1],
    native: (b) => b.vec4(shaderFlipNode(b, b.vec3(0.2, 0.4, 0.6), "xz"), 1),
    reference: () => vec4(new FlipNode(vec3(0.2, 0.4, 0.6), "xz"), 1),
  },
  {
    name: "JoinNode",
    expected: [0.25, 0.4, 0.75, 1],
    native: (b) => b.vec4(shaderJoinNode(b, [0.25, b.vec2(0.4, 0.75)]), 1),
    reference: () => vec4(new JoinNode([float(0.25), vec2(0.4, 0.75)]), 1),
  },
  {
    name: "MemberNode",
    expected: [0.2, 0.5, 0.8, 1],
    native: (b) => {
      const type = new ShaderStructType({ extent: "vec2", weight: "float" });
      const record = type.create(b, {
        extent: b.vec2(0.2, 0.5),
        weight: b.constant(0.8),
      });
      return b.vec4(
        shaderMemberNode(record, "extent"),
        shaderMemberNode(record, "weight"),
        1,
      );
    },
    reference: () => {
      const Span = struct({ extent: "vec2", weight: "float" }, "Span");
      const record = Span({ extent: vec2(0.2, 0.5), weight: float(0.8) });
      return vec4(
        new MemberNode(record, "extent"),
        new MemberNode(record, "weight"),
        1,
      );
    },
  },
  {
    name: "SetNode",
    expected: [0.7, 0.9, 0.3, 0.4],
    native: (b) =>
      shaderSetNode(b, b.vec4(0.1, 0.2, 0.3, 0.4), "xy", b.vec2(0.7, 0.9)),
    reference: () =>
      new SetNode(vec4(0.1, 0.2, 0.3, 0.4), "xy", vec2(0.7, 0.9)),
  },
  {
    name: "SplitNode",
    expected: [0.15, 0.35, 0.95, 0.625],
    native: (b) =>
      b.vec4(shaderSplitNode(b, b.vec4(0.05, 0.15, 0.35, 0.95), "yzw"), 0.625),
    reference: () =>
      vec4(new SplitNode(vec4(0.05, 0.15, 0.35, 0.95), "yzw"), 0.625),
  },
];

window.shaderStructuralProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const geometry = planeGeometry({ width: 2, height: 2 });
  const rg = new T.PlaneGeometry(2, 2);
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  scene.add(camera);
  const rs = new T.Scene(),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    for (const row of caseRows) {
      const target = new RenderTarget({ width: 1, height: 1, format: "rgba8" });
      const rt = new T.RenderTarget(1, 1);
      rt.texture.colorSpace = T.NoColorSpace;
      try {
        const builder = new NodeMaterialBuilder();
        builder.output.color = row.native(builder);
        const material = builder.build();
        const mesh = new Mesh(geometry, material);
        scene.add(mesh);
        resolveWorldTransforms(scene);
        const refMat = new T.MeshBasicNodeMaterial();
        refMat.fragmentNode = row.reference();
        const refMesh = new T.Mesh(rg, refMat);
        rs.add(refMesh);
        reference.setRenderTarget(rt);
        reference.render(rs, rc);
        native.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        const actual = Array.from(
          new Uint8Array(await native.readPixels(target)),
        );
        const referenceBytes = Array.from(
          await reference.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1),
        ).slice(0, 4);
        let max = 0;
        let cpu = 0;
        for (let i = 0; i < 4; i++) {
          max = Math.max(max, Math.abs(actual[i] - referenceBytes[i]) / 255);
          cpu = Math.max(cpu, Math.abs(actual[i] / 255 - row.expected[i]));
          cpu = Math.max(
            cpu,
            Math.abs(referenceBytes[i] / 255 - row.expected[i]),
          );
        }
        rows.push({
          name: row.name,
          max,
          cpu,
          actual,
          reference: referenceBytes,
        });
        material.dispose();
        scene.remove(mesh);
        rs.remove(refMesh);
        refMat.dispose();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`structural row "${row.name}": ${message}`);
      } finally {
        target.dispose();
        rt.dispose();
      }
    }

    return { rows };
  } finally {
    geometry.dispose();
    rg.dispose();
    native.dispose();
    await reference.dispose();
  }
};

document.body.dataset.shaderStructural = "ready";
