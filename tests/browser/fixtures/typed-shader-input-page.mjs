import * as M from "@fourjs/math";
import { NodeMaterial, NodeMaterialBuilder } from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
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
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import { float, select, uniform, uv, vec2, vec3, vec4 } from "three/tsl";

function values(math) {
  return [
    false,
    true,
    -37,
    41,
    new math.Vector2(11, 31),
    new math.Vector3(13, 17, 43),
    new math.Vector4(19, 23, 29, 59),
    new math.Matrix2().set(43, 47, 53, 59),
    new math.Matrix3().set(2, 3, 5, 7, 11, 13, 17, 19, 23),
    new math.Matrix4().set(
      2,
      3,
      5,
      7,
      11,
      13,
      17,
      19,
      23,
      29,
      31,
      37,
      41,
      43,
      47,
      53,
    ),
  ];
}

function nativeMaterial() {
  const b = new NodeMaterialBuilder();
  const data = values(M);
  const columns = data.map((v, i) =>
    b.constant(v, { type: i === 2 ? "int" : undefined, precision: "high" }),
  );
  const [off, on, integer, scalar, v2, v3, v4, m2, m3, m4] = columns;
  const samples = [
    off.choose(29, 13),
    on.choose(29, 13),
    b.packed("intToFloat", integer).abs(),
    scalar,
    v2.swizzle("y"),
    v3.swizzle("z"),
    v4.swizzle("w"),
    m2.multiply([0, 1]).swizzle("x"),
    m3.multiply([0, 0, 1]).swizzle("x"),
    m4.multiply([0, 0, 0, 1]).swizzle("x"),
  ];
  const at = b.uv().swizzle("x").multiply(samples.length).floor();
  const value = b.switchValue(
    at,
    samples.map((sample, i) => ({ labels: [i], value: sample })),
    0,
  );
  const gain = b.uniform("offset", "float", "medium");
  b.output.color = b.vec4(value.divide(255), value.add(gain).divide(255), 0, 1);
  return new NodeMaterial(JSON.parse(JSON.stringify(b.graph())));
}

function referenceMaterial(offset) {
  const samples = values(T).map((value, i) => {
    const input = new T.InputNode(value, i === 2 ? T.NodeType.INTEGER : null);
    const literal = new T.ConstNode(
      input.value,
      input.generateNodeType(),
    ).setPrecision("high");
    switch (input.generateNodeType()) {
      case T.NodeType.BOOLEAN:
        return select(literal, float(29), float(13));
      case T.NodeType.INTEGER:
        return float(literal).abs();
      case T.NodeType.FLOAT:
        return literal;
      case T.NodeType.VECTOR2:
        return literal.y;
      case T.NodeType.VECTOR3:
        return literal.z;
      case T.NodeType.VECTOR4:
        return literal.w;
      case T.NodeType.MATRIX2:
        return literal.mul(vec2(0, 1)).x;
      case T.NodeType.MATRIX3:
        return literal.mul(vec3(0, 0, 1)).x;
      case T.NodeType.MATRIX4:
        return literal.mul(vec4(0, 0, 0, 1)).x;
      default:
        throw new Error("Unexpected r187 input type");
    }
  });
  const at = uv().x.mul(samples.length).floor();
  const value = samples
    .reduce(
      (previous, sample, i) => select(at.equal(i), sample, previous),
      float(0),
    )
    .toVar();
  const material = new T.MeshBasicNodeMaterial();
  material.fragmentNode = vec4(
    value.div(255),
    value.add(offset).div(255),
    0,
    1,
  );
  return material;
}

window.typedShaderInputs = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({ forceWebGL: !gpu });
  const width = 10;
  const target = new RenderTarget({ width, height: 1 }),
    rt = new T.RenderTarget(width, 1);
  const geometry = planeGeometry({ width: 2, height: 2 }),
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
  const offset = uniform(0).setPrecision("medium");
  const material = nativeMaterial(),
    rm = referenceMaterial(offset);
  const scene = new Scene(),
    rs = new T.Scene();
  scene.add(new Mesh(geometry, material));
  rs.add(new T.Mesh(rg, rm));
  const frames = [];
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    reference.setRenderTarget(rt);
    resolveWorldTransforms(scene);
    for (const phase of [0, 1]) {
      material.setUniform("offset", phase);
      offset.value = phase;
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      reference.render(rs, rc);
      const actual = new Uint8Array(await renderer.readPixels(target));
      const original = await reference.readRenderTargetPixelsAsync(
        rt,
        0,
        0,
        width,
        1,
      );
      frames.push({ actual: [...actual], original: [...original] });
    }
    return frames;
  } finally {
    for (const resource of [geometry, rg, target, rt, material, rm, renderer])
      resource.dispose();
    await reference.dispose();
  }
};
document.body.dataset.typedShaderInputs = "ready";
