import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  ShaderFunction,
  ShaderStorageBuffer,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as Three from "three/webgpu";
import {
  Fn,
  If,
  Loop,
  Break,
  int,
  uint,
  ivec2,
  ivec3,
  ivec4,
  uvec2,
  uvec3,
  uvec4,
  float,
  vec4,
  uv,
  select,
  unpack4xU8,
  instanceIndex,
} from "three/tsl";

const values = { int, uint, ivec2, uvec2, ivec3, uvec3, ivec4, uvec4 };
const first = [0x81234567, 0xf1000001, 0x10203055, 0x76abcdef];
const second = [0x81234569, 0x2345ab93, 0x89abcdef, 0xfe00007d];
const components = "xyzw";

function nativeMaterial(type, lanes, width, target, reusable) {
  const b = new NodeMaterialBuilder();
  const cell = b.uv().swizzle("x").multiply(width).floor();
  const row = cell.divide(lanes).floor().clamp(0, 1);
  const word = b.storage("words", type, 2, row);
  const sum = b.sumStorage("words", type, 2, 2);
  const needle = b.integer(type, lanes === 1 ? target[0] : target);
  const found = b.findStorage("words", type, 2, needle);
  function bytes(value) {
    const bits = type.startsWith("i") ? b.bitcast(value, "uint") : value;
    return b.packed("uvec4ToFloat", b.packed("unpack4xU8", bits)).divide(255);
  }
  const lane = (v, i) => (lanes === 1 ? v : v.swizzle(components[i]));
  let color = bytes(lane(word, 0));
  for (let i = 1; i < lanes; i++)
    color = cell
      .mod(lanes)
      .compare("==", i)
      .choose(bytes(lane(word, i)), color);
  b.output.color = cell
    .compare("<", 2 * lanes)
    .choose(
      color,
      cell
        .compare("==", 2 * lanes)
        .choose(
          bytes(lane(sum, lanes - 1)),
          b.vec4(found.add(1).divide(255), 0, 0, 1),
        ),
    );
  if (!reusable) return b.build();
  const caller = new NodeMaterialBuilder();
  const fn = new ShaderFunction({
    name: "integerWords",
    graph: b.graph(),
    parameters: [],
  });
  caller.output.color = fn.call(caller);
  return caller.build();
}

function referenceMaterial(type, lanes, width, attribute, target) {
  const material = new Three.MeshBasicNodeMaterial();
  const data = new Three.StorageBufferNode(attribute, type, 2).toReadOnly();
  const make = values[type],
    needle = make(...target);
  const cell = uv().x.mul(width).floor();
  const word = data.element(cell.div(lanes).floor().clamp(0, 1).toUint());
  const lane = (v, i) => (lanes === 1 ? v : v[components[i]]);
  const bytes = (v) => vec4(unpack4xU8(uint(v))).div(255);
  material.fragmentNode = Fn(() => {
    const sum = make(0).toVar(),
      found = float(-1).toVar();
    Loop(2, ({ i }) => {
      sum.addAssign(data.element(i));
    });
    Loop(2, ({ i }) => {
      const same = data.element(i).equal(needle);
      If(lanes === 1 ? same : same.all(), () => {
        found.assign(float(i));
        Break();
      });
    });
    let color = bytes(lane(word, 0));
    for (let i = 1; i < lanes; i++)
      color = select(cell.mod(lanes).equal(i), bytes(lane(word, i)), color);
    return select(
      cell.lessThan(2 * lanes),
      color,
      select(
        cell.equal(2 * lanes),
        bytes(lane(sum, lanes - 1)),
        vec4(found.add(1).div(255), 0, 0, 1),
      ),
    );
  })();
  return material;
}

async function compareType(native, reference, type, lanes, reusable = false) {
  const signed = type.startsWith("i"),
    ArrayType = signed ? Int32Array : Uint32Array;
  const a = Array.from(new ArrayType(first.slice(0, lanes)));
  const b = Array.from(new ArrayType(second.slice(0, lanes)));
  const initial = [...a, ...b],
    edited = [...b, ...a];
  const computed = Array.from(
    new ArrayType(initial.map((v) => v ^ 0x6699cc33)),
  );
  const width = 2 * lanes + 2,
    cpu = new ShaderStorageBuffer(type, 2);
  cpu.data.set(initial);
  const material = nativeMaterial(type, lanes, width, b, reusable);
  material.setStorage("words", cpu);
  const attribute = new Three.StorageBufferAttribute(
    new ArrayType(initial),
    lanes,
  );
  const rm = referenceMaterial(type, lanes, width, attribute, b);
  const plane = planeGeometry({ width: 2, height: 2 }),
    rp = new Three.PlaneGeometry(2, 2);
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
  scene.add(new Mesh(plane, material), camera);
  resolveWorldTransforms(scene);
  const rs = new Three.Scene(),
    rc = new Three.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  rs.add(new Three.Mesh(rp, rm));
  const target = new RenderTarget({ width, height: 1 }),
    rt = new Three.RenderTarget(width, 1);
  rt.texture.colorSpace = Three.NoColorSpace;
  const buffer = native.createComputeBuffer({
    size: 2 * (lanes === 3 ? 4 : lanes) * 4,
  });
  const destination = new Three.StorageBufferNode(attribute, type, 2);
  const kernel = Fn(() => {
    destination
      .element(instanceIndex)
      .assign(
        select(
          instanceIndex.equal(0),
          values[type](...computed.slice(0, lanes)),
          values[type](...computed.slice(lanes)),
        ),
      );
  })().compute(2);
  const rows = [];
  function updateReference(words) {
    // r187 pads a three-component storage attribute again on every CPU upload.
    attribute.array = new ArrayType(words);
    attribute.needsUpdate = true;
  }
  async function draw(phase, words, index) {
    native.render(scene, [createFullscreenViewport(camera)], undefined, target);
    reference.setRenderTarget(rt);
    reference.render(rs, rc);
    const actual = new Uint8Array(await native.readPixels(target));
    const oracle = await reference.readRenderTargetPixelsAsync(
      rt,
      0,
      0,
      width,
      1,
    );
    const sum = words[lanes - 1] + words[2 * lanes - 1];
    const expected = [...words, sum].flatMap((word) =>
      [0, 8, 16, 24].map((shift) => (word >>> shift) & 255),
    );
    expected.push(index + 1, 0, 0, 255);
    rows.push({
      type,
      reusable,
      phase,
      actual: Array.from(actual),
      reference: Array.from(oracle).slice(0, width * 4),
      expected,
    });
  }
  let detach;
  try {
    await draw("initial", initial, 1);
    cpu.data.set(edited);
    cpu.markUpdated();
    updateReference(edited);
    await draw("CPU update", edited, 0);
    const scalar = signed ? "i32" : "u32";
    const valueType = lanes === 1 ? scalar : "vec" + lanes + "<" + scalar + ">";
    function literal(words) {
      return (
        valueType +
        "(" +
        words.map((v) => String(v) + (signed ? "i" : "u")).join(",") +
        ")"
      );
    }
    native.compute({
      shader: `@group(0) @binding(0) var<storage,read_write> words: array<${valueType}>;
        @compute @workgroup_size(2) fn computeMain(@builtin(global_invocation_id) id:vec3u) {
          if (id.x == 0u) { words[0] = ${literal(computed.slice(0, lanes))}; }
          else { words[1] = ${literal(computed.slice(lanes))}; }
        }`,
      bindings: [buffer],
      workgroups: [1, 1, 1],
    });
    detach = buffer.bindNodeStorage(material, "words");
    await reference.computeAsync(kernel);
    await draw("compute override", computed, -1);
    detach();
    updateReference(edited);
    await draw("detached CPU buffer", edited, 0);
    return rows;
  } finally {
    detach?.();
    for (const resource of [
      buffer,
      kernel,
      material,
      rm,
      cpu,
      plane,
      rp,
      target,
      rt,
    ])
      resource.dispose();
  }
}

window.probeIntegerStorage = async () => {
  registerWebgpuNodeMaterialPipeline();
  const native = new WebgpuRenderer(),
    reference = new Three.WebGPURenderer({
      canvas: document.createElement("canvas"),
    });
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    for (const type of Object.keys(values)) {
      const lanes = Number(type.at(-1)) || 1;
      rows.push(...(await compareType(native, reference, type, lanes)));
      if (type === "int" || type === "uvec3") {
        rows.push(...(await compareType(native, reference, type, lanes, true)));
      }
    }
    return rows;
  } finally {
    native.dispose();
    await reference.dispose();
  }
};
document.body.dataset.integerStorage = "ready";
