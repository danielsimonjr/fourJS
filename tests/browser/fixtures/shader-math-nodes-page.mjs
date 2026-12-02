import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderBitcastNode,
  shaderBitcountNode,
  shaderConditionalNode,
  shaderMathNode,
  shaderOperatorNode,
  shaderPackFloatNode,
  shaderPacked4x8IntegerNode,
  shaderTslConstant,
  shaderUnpackFloatNode,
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
  BitcastNode,
  BitcountNode,
  ConditionalNode,
  EPSILON,
  HALF_PI,
  INFINITY,
  MathNode,
  OperatorNode,
  PackFloatNode,
  Packed4x8IntegerNode,
  PI,
  PI2,
  TWO_PI,
  UnpackFloatNode,
  bitcast,
  float,
  uint,
  vec2,
  uniform,
  vec3,
  vec4,
  unpack4xU8,
} from "three/tsl";

function nativePackedRgba(builder, word) {
  const lanes = builder.packed("unpack4xU8", word);
  return builder.packed("uvec4ToFloat", lanes).divide(255);
}

function refPackedRgba(word) {
  return vec4(unpack4xU8(word)).div(255);
}

function bytesFromUint(word) {
  return [
    word & 255,
    (word >>> 8) & 255,
    (word >>> 16) & 255,
    (word >>> 24) & 255,
  ];
}

function laneDot4U8(x, y) {
  const lane = (byte) => byte;
  return [0, 8, 16, 24].reduce(
    (sum, shift) => sum + lane((x >>> shift) & 255) * lane((y >>> shift) & 255),
    0,
  );
}

function expectedWords(binding, inputs) {
  switch (binding) {
    case "MathNode": {
      const s = Math.sin(inputs[0]);
      const c = Math.cos(inputs[0]);
      const d =
        (inputs[1][0] * inputs[2][0] + inputs[1][1] * inputs[2][1]) / 10;
      return [
        Math.round(127.5 * (1 + s)),
        Math.round(127.5 * (1 + c)),
        Math.round(127.5 * (1 + d)),
        255,
      ];
    }
    case "OperatorNode": {
      const sum = inputs[0] + inputs[1];
      const channel = Math.round((sum / 6) * 255);
      return [channel, channel, channel, 255];
    }
    case "ConditionalNode":
      return inputs[0] > inputs[1] ? [212, 48, 64, 255] : [48, 212, 64, 255];
    case "BitcastNode": {
      const view = new DataView(new ArrayBuffer(4));
      view.setUint32(0, inputs[0], true);
      const value = view.getFloat32(0, true);
      const channel = Math.round(Math.max(0, Math.min(255, value * 255)));
      return [channel, channel, channel, 255];
    }
    case "BitcountNode": {
      const count = (inputs[0] >>> 0).toString(2).replaceAll("0", "").length;
      const channel = Math.round((count / 32) * 255);
      return [channel, channel, channel, 255];
    }
    case "PackFloatNode":
      return bytesFromUint(inputs[0]);
    case "UnpackFloatNode": {
      const view = new DataView(new ArrayBuffer(4));
      view.setUint32(0, inputs[0], true);
      const x = view.getFloat16(0, true);
      const y = view.getFloat16(2, true);
      return [Math.round(127.5 * (1 + x)), Math.round(127.5 * (1 + y)), 0, 255];
    }
    case "Packed4x8IntegerNode":
      return bytesFromUint(laneDot4U8(inputs[0], inputs[1]));
    case "EPSILON": {
      const channel = Math.round(1e-6 * 1e6);
      return [channel, channel, channel, 255];
    }
    case "HALF_PI": {
      const channel = Math.round(Math.cos(Math.PI * 0.5) * 1e3) % 256;
      return [channel, channel, channel, 255];
    }
    case "INFINITY": {
      const channel = Math.round(Math.min(3, 1e6)) % 256;
      return [channel, channel, channel, 255];
    }
    case "PI": {
      const channel = Math.round(Math.abs(Math.sin(Math.PI)) * 1e8) % 256;
      return [channel, channel, channel, 255];
    }
    case "PI2": {
      const channel = Math.round(Math.abs(Math.cos(Math.PI * 2)) * 1e8) % 256;
      return [channel, channel, channel, 255];
    }
    case "TWO_PI": {
      const channel = Math.round(Math.abs(Math.sin(Math.PI * 2)) * 1e8) % 256;
      return [channel, channel, channel, 255];
    }
    default:
      return [0, 0, 0, 255];
  }
}

function nativeByteColor(builder, word) {
  let w = builder.expression(word);
  const kind = builder.typeOf(w);
  if (kind === "float") w = builder.bitcast(w.floor(), "uint");
  else if (kind.startsWith("i")) w = builder.bitcast(w, "uint");
  const mask = builder.integer("uint", 255);
  const lane = (shift) => {
    const bits = shift ? w.shiftRight(builder.integer("uint", shift)) : w;
    return builder.packed("uintToFloat", bits.bitAnd(mask)).divide(255);
  };
  return builder.vec4(lane(0), lane(8), lane(16), lane(24));
}

function refByteColor(word) {
  const mask = uint(255);
  const lane = (shift) =>
    (shift ? word.shiftRight(uint(shift)) : word).bitAnd(mask).div(255);
  return vec4(lane(0), lane(8), lane(16), lane(24));
}

const cases = [
  {
    binding: "MathNode",
    uniforms: { angle: 0.65, va: [2, 3], vb: [4, -1] },
    inputs: [0.65, [2, 3], [4, -1]],
  },
  {
    binding: "OperatorNode",
    uniforms: { x: 1.25, y: 2.5 },
    inputs: [1.25, 2.5],
  },
  {
    binding: "ConditionalNode",
    uniforms: { x: 3.2, y: 1.4 },
    inputs: [3.2, 1.4],
  },
  {
    binding: "BitcastNode",
    uniforms: {},
    inputs: [0x3f800000],
  },
  {
    binding: "BitcountNode",
    uniforms: {},
    inputs: [0xff],
  },
  {
    binding: "PackFloatNode",
    uniforms: {},
    inputs: [0x3e00c000, [-2, 1.5]],
  },
  {
    binding: "UnpackFloatNode",
    uniforms: {},
    inputs: [0xba003800],
  },
  {
    binding: "Packed4x8IntegerNode",
    uniforms: {},
    inputs: [0xf5ed73a7, 0x82f18709],
  },
  { binding: "EPSILON", uniforms: {}, inputs: [] },
  { binding: "HALF_PI", uniforms: {}, inputs: [] },
  { binding: "INFINITY", uniforms: {}, inputs: [] },
  { binding: "PI", uniforms: {}, inputs: [] },
  { binding: "PI2", uniforms: {}, inputs: [] },
  { binding: "TWO_PI", uniforms: {}, inputs: [] },
];

function buildGraphs(binding, inputs) {
  const builder = new NodeMaterialBuilder();
  let reference;
  switch (binding) {
    case "MathNode": {
      const angle = builder.uniform("angle", "float");
      const sin = shaderMathNode(builder, "sin", angle);
      const cos = shaderMathNode(builder, "cos", angle);
      const dot = shaderMathNode(
        builder,
        "dot",
        builder.uniform("va", "vec2"),
        builder.uniform("vb", "vec2"),
      );
      builder.output.color = builder.vec4(
        sin.add(1).multiply(0.5),
        cos.add(1).multiply(0.5),
        dot.divide(10).add(1).multiply(0.5),
        1,
      );
      reference = vec4(
        new MathNode(MathNode.SIN, float(inputs[0])).add(1).mul(0.5),
        new MathNode(MathNode.COS, float(inputs[0])).add(1).mul(0.5),
        new MathNode(MathNode.DOT, vec2(...inputs[1]), vec2(...inputs[2]))
          .div(10)
          .add(1)
          .mul(0.5),
        1,
      );
      break;
    }
    case "OperatorNode": {
      const sum = shaderOperatorNode(
        builder,
        "+",
        builder.uniform("x", "float"),
        builder.uniform("y", "float"),
      );
      const scaled = sum.divide(6);
      builder.output.color = builder.vec4(scaled, scaled, scaled, 1);
      const added = new OperatorNode(
        "+",
        float(inputs[0]),
        float(inputs[1]),
      ).div(6);
      reference = vec4(added, added, added, 1);
      break;
    }
    case "ConditionalNode": {
      const picked = shaderConditionalNode(
        builder,
        builder
          .uniform("x", "float")
          .compare(">", builder.uniform("y", "float")),
        builder.vec3(212 / 255, 48 / 255, 64 / 255),
        builder.vec3(48 / 255, 212 / 255, 64 / 255),
      );
      builder.output.color = builder.vec4(picked, 1);
      reference = vec4(
        new ConditionalNode(
          float(inputs[0]).greaterThan(float(inputs[1])),
          vec3(212 / 255, 48 / 255, 64 / 255),
          vec3(48 / 255, 212 / 255, 64 / 255),
        ),
        1,
      );
      break;
    }
    case "BitcastNode": {
      const value = shaderBitcastNode(
        builder,
        builder.integer("uint", inputs[0]),
        "float",
      );
      const scaled = value.multiply(255);
      builder.output.color = builder.vec4(scaled, scaled, scaled, 1);
      const cast = new BitcastNode(uint(inputs[0]), "float").mul(255);
      reference = vec4(cast, cast, cast, 1);
      break;
    }
    case "BitcountNode": {
      const ones = builder
        .packed(
          "uintToFloat",
          shaderBitcountNode(
            builder,
            "countOneBits",
            builder.integer("uint", inputs[0]),
          ),
        )
        .divide(32);
      builder.output.color = builder.vec4(ones, ones, ones, 1);
      const counted = new BitcountNode(
        BitcountNode.COUNT_ONE_BITS,
        uint(inputs[0]),
      )
        .toFloat()
        .div(32);
      reference = vec4(counted, counted, counted, 1);
      break;
    }
    case "PackFloatNode": {
      const packed = shaderPackFloatNode(
        builder,
        "float16",
        builder.constant(inputs[1]),
      );
      builder.output.color = nativePackedRgba(builder, packed);
      reference = refPackedRgba(
        new PackFloatNode("float16", vec2(...inputs[1])),
      );
      break;
    }
    case "UnpackFloatNode": {
      const lanes = shaderUnpackFloatNode(
        builder,
        "float16",
        builder.integer("uint", inputs[0]),
      );
      builder.output.color = builder.vec4(
        lanes.swizzle("x").add(1).multiply(0.5),
        lanes.swizzle("y").add(1).multiply(0.5),
        0,
        1,
      );
      reference = vec4(
        new UnpackFloatNode("float16", uint(inputs[0])).x.add(1).mul(0.5),
        new UnpackFloatNode("float16", uint(inputs[0])).y.add(1).mul(0.5),
        0,
        1,
      );
      break;
    }
    case "Packed4x8IntegerNode": {
      const dot = shaderPacked4x8IntegerNode(
        builder,
        "dot4U8Packed",
        builder.integer("uint", inputs[0]),
        builder.integer("uint", inputs[1]),
      );
      builder.output.color = nativePackedRgba(builder, dot);
      reference = refPackedRgba(
        bitcast(
          new Packed4x8IntegerNode(
            Packed4x8IntegerNode.DOT4_U8_PACKED,
            uint(inputs[0]),
            uint(inputs[1]),
          ),
          "uint",
        ),
      );
      break;
    }
    case "EPSILON":
    case "HALF_PI":
    case "INFINITY":
    case "PI":
    case "PI2":
    case "TWO_PI": {
      const nativeConst = shaderTslConstant(builder, binding);
      let scaled = nativeConst;
      let refConst = { EPSILON, HALF_PI, INFINITY, PI, PI2, TWO_PI }[binding];
      if (binding === "EPSILON") scaled = nativeConst.multiply(1e6);
      else if (binding === "HALF_PI") scaled = nativeConst.cos().multiply(1e3);
      else if (binding === "INFINITY") scaled = nativeConst.min(3);
      else if (binding === "PI") scaled = nativeConst.sin().multiply(1e8);
      else if (binding === "PI2") scaled = nativeConst.cos().multiply(1e8);
      else scaled = nativeConst.sin().multiply(1e8);
      const gray = scaled.abs().floor().mod(256).divide(255);
      builder.output.color = builder.vec4(gray, gray, gray, 1);
      if (binding === "EPSILON") refConst = EPSILON.mul(1e6);
      else if (binding === "HALF_PI") refConst = HALF_PI.cos().mul(1e3);
      else if (binding === "INFINITY") refConst = INFINITY.min(3);
      else if (binding === "PI") refConst = PI.sin().mul(1e8);
      else if (binding === "PI2") refConst = PI2.cos().mul(1e8);
      else refConst = TWO_PI.sin().mul(1e8);
      const refGray = refConst.abs().floor().mod(256).div(255);
      reference = vec4(refGray, refGray, refGray, 1);
      break;
    }
    default:
      reference = vec4(0);
  }
  return { material: builder.build(), reference };
}

async function drawPair(native, reference, item) {
  const target = new RenderTarget({
      width: 1,
      height: 1,
      format: "rgba8",
    }),
    rt = new T.RenderTarget(1, 1);
  const geo = planeGeometry({ width: 2, height: 2 }),
    rg = new T.PlaneGeometry(2, 2);
  const scene = new Scene(),
    rs = new T.Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 2;
  const { material, reference: fragment } = buildGraphs(
    item.binding,
    item.inputs,
  );
  const mesh = new Mesh(geo, material);
  const rm = new T.MeshBasicNodeMaterial();
  rm.fragmentNode = fragment;
  scene.add(mesh, camera);
  rs.add(new T.Mesh(rg, rm), rc);
  try {
    for (const [name, value] of Object.entries(item.uniforms)) {
      material.setUniform(name, value);
    }
    native.render(scene, [createFullscreenViewport(camera)], undefined, target);
    resolveWorldTransforms(scene);
    reference.setRenderTarget(rt);
    reference.render(rs, rc);
    const actual = [...new Uint8Array(await native.readPixels(target))],
      other = [
        ...new Uint8Array(
          await reference.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1),
        ),
      ];
    return {
      binding: item.binding,
      actual,
      reference: other,
      expected: expectedWords(item.binding, item.inputs),
    };
  } finally {
    target.dispose();
    rt.dispose();
    material.dispose();
    rm.dispose();
    geo.dispose();
    rg.dispose();
  }
}

window.shaderMathNodesProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({
    forceWebGL: !gpu,
    canvas: document.createElement("canvas"),
  });
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    reference.setSize(1, 1);
    const rows = [];
    for (const item of cases) {
      rows.push(await drawPair(native, reference, item));
    }
    return rows;
  } finally {
    native.dispose();
    reference.dispose();
  }
};

document.body.dataset.shaderMathNodes = "ready";
