import * as T from "three/webgpu";
import {
  Fn,
  instance,
  instanceColor,
  normalLocal,
  positionLocal,
  varying,
  uniform,
  vec3,
  vec4,
  mrt,
  output,
  velocity,
} from "three/tsl";
import {
  BufferAttribute,
  InterleavedStream,
  planeGeometry,
} from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderInstanceBindings,
  ShaderVelocityBindings,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  resolveWorldTransforms,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";

function data(capacity, storage) {
  const matrices = new InterleavedStream(
    new Float32Array(capacity * 16),
    16,
    "instance",
  );
  const colors = new BufferAttribute(
    new Uint8Array(capacity * 3),
    3,
    true,
    "instance",
  );
  const RefAttr = storage
    ? T.StorageInstancedBufferAttribute
    : T.InstancedBufferAttribute;
  const m = new RefAttr(new Float32Array(capacity * 16), 16);
  const c = storage
    ? new RefAttr(new Float32Array(capacity * 3), 3)
    : new RefAttr(new Uint8Array(capacity * 3), 3, true);
  if (capacity > 2) {
    m.setUsage(T.DynamicDrawUsage);
    c.setUsage(T.DynamicDrawUsage);
  }
  return { native: { matrices, colors, count: 2 }, refMatrix: m, refColor: c };
}
function fill(input, phase, group) {
  const { native, refMatrix, refColor } = input;
  for (let i = 0; i < 2; i++) {
    const a = (group ? -0.1 : 0.15) * phase + (i ? -0.05 : 0.07),
      sx = 1 + 0.11 * phase,
      sy = 0.97 - 0.07 * phase;
    const mat = new T.Matrix4().makeRotationZ(a);
    mat.scale(new T.Vector3(sx, sy, 1 + 0.09 * phase));
    mat.elements[8] = 0.08 * (phase + i);
    mat.elements[9] = -0.13 * group;
    mat.setPosition(
      i * 0.38 - 0.19 + (group ? -0.023 : 0.021) * phase,
      0.013 * phase,
      0.04 * i,
    );
    mat.toArray(native.matrices.array, 16 * i);
    native.colors?.array.set(
      [
        44 + 42 * i + 9 * phase,
        85 + 40 * group - 8 * phase,
        145 + 6 * phase - 28 * i,
      ],
      3 * i,
    );
  }
  native.matrices.markDirty();
  refMatrix.array.set(native.matrices.array);
  refMatrix.needsUpdate = true;
  if (native.colors) {
    native.colors.markDirty();
    if (refColor.array instanceof Float32Array)
      refColor.array.set(native.colors.toFloat32());
    else refColor.array.set(native.colors.array);
    refColor.needsUpdate = true;
  }
}

window.instancingProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({ forceWebGL: !gpu });
  await ref.init();
  const target = new RenderTarget({ width: 64, height: 1 });
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    otherCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = otherCamera.position.z = 2;
  const rows = [];
  try {
    for (const sourceKind of [
      "captured",
      "object",
      "white",
      "large",
      ...(gpu ? ["storage"] : []),
    ])
      for (const motion of [false, true]) {
        const captured = sourceKind !== "object",
          colored = sourceKind !== "white";
        const inputs = Array.from({ length: 2 }, () =>
          data(sourceKind === "large" ? 2049 : 2, sourceKind === "storage"),
        );
        if (!colored) for (const d of inputs) delete d.native.colors;
        const map = new WeakMap(),
          scene = new Scene(),
          refScene = new T.Scene();
        const b = new NodeMaterialBuilder(),
          bindings = new ShaderInstanceBindings(
            b,
            captured ? inputs[0].native : (object) => map.get(object),
          );
        const mode = b.uniform("instanceMode", "float"),
          refMode = uniform(0);
        const transform = bindings.position();
        b.output.positionOffset = transform.subtract(b.attribute("position"));
        const vel = new ShaderVelocityBindings(b);
        const encode = (x) =>
          b.vec4(b.interpolate(x).multiply(0.32).add(0.43), 1);
        b.output.color = motion
          ? b.vec4(
              vel
                .read(transform, bindings.previousPosition())
                .multiply(1.27)
                .add(0.46),
              0.3,
              1,
            )
          : mode
              .compare("==", 0)
              .choose(
                b.vec4(b.interpolate(bindings.color()), 1),
                mode
                  .compare("==", 1)
                  .choose(encode(bindings.normal()), encode(transform)),
              );
        const mat = b.build(),
          refMat = new T.MeshBasicNodeMaterial();
        if (!motion) {
          const encodeRef = (x) => vec4(varying(x).mul(0.32).add(0.43), 1);
          refMat.fragmentNode = refMode
            .equal(0)
            .select(
              vec4(colored ? instanceColor : vec3(1), 1),
              refMode
                .equal(1)
                .select(encodeRef(normalLocal), encodeRef(positionLocal)),
            );
        }
        if (captured)
          refMat.positionNode = Fn(() => {
            instance(inputs[0].refMatrix, colored ? inputs[0].refColor : null);
            return positionLocal;
          })();
        setShaderDrawHooks(mat, {
          object(ctx) {
            bindings.hooks.object(ctx);
            if (motion) vel.hooks.object(ctx);
          },
          afterObject(ctx) {
            bindings.hooks.afterObject(ctx);
            if (motion) vel.hooks.afterObject(ctx);
          },
        });
        const geo = planeGeometry({ width: 0.28, height: 1.65 }),
          base = new T.PlaneGeometry(0.28, 1.65);
        for (let i = 0; i < geo.vertexCount; i++) {
          geo.normals.set([0.17, 0.23, 0.956], i * 3);
          base.getAttribute("normal").setXYZ(i, 0.17, 0.23, 0.956);
        }
        const refGeo = captured
          ? new T.InstancedBufferGeometry().copy(base)
          : base;
        if (captured) refGeo.instanceCount = 2;
        const refMeshes = [];
        for (let group = 0; group < (captured ? 1 : 2); group++) {
          const x = captured ? 0 : group - 0.5;
          const mesh = new Mesh(geo, mat);
          const r = captured
            ? new T.Mesh(refGeo, refMat)
            : new T.InstancedMesh(refGeo, refMat, 2);
          if (!captured) {
            r.instanceMatrix = inputs[group].refMatrix;
            r.instanceColor = colored ? inputs[group].refColor : null;
          }
          mesh.position.set(x, 0, 0);
          r.position.x = x;
          scene.add(mesh);
          refScene.add(r);
          map.set(mesh, inputs[group].native);
          refMeshes.push(r);
        }
        const rt = new T.RenderTarget(64, 1, { count: motion ? 2 : 1 });
        if (motion) {
          rt.textures[0].name = "output";
          rt.textures[1].name = "velocity";
          ref.setMRT(
            mrt({
              output,
              velocity: vec4(velocity.mul(1.27).add(0.46), 0.3, 1),
            }),
          );
        }
        try {
          for (let phase = 0; phase < 4; phase++) {
            for (let i = 0; i < refMeshes.length; i++) {
              fill(inputs[i], phase, i);
              const count = phase === 2 ? (i === 1 ? 0 : 1) : 2;
              inputs[i].native.count = count;
              if (captured) refGeo.instanceCount = count;
              else refMeshes[i].count = count;
            }
            if (motion)
              await new Promise((done) => requestAnimationFrame(done));
            resolveWorldTransforms(scene);
            for (let channel = 0; channel < (motion ? 1 : 3); channel++) {
              if (!motion) {
                mat.setUniform("instanceMode", channel);
                refMode.value = channel;
              }
              renderer.render(
                scene,
                [
                  {
                    ...createFullscreenViewport(camera),
                    clearColor: [0, 0, 0, motion ? 1 : 0],
                  },
                ],
                undefined,
                target,
              );
              ref.setRenderTarget(rt);
              ref.render(refScene, otherCamera);
              const actual = new Uint8Array(await renderer.readPixels(target)),
                expected = await ref.readRenderTargetPixelsAsync(
                  rt,
                  0,
                  0,
                  64,
                  1,
                  motion ? 1 : 0,
                );
              for (let x = 0; x < 64; x++)
                rows.push({
                  name: sourceKind,
                  phase,
                  channel: motion ? 3 : channel,
                  x,
                  actual: [...actual.slice(4 * x, 4 * x + 4)],
                  expected: [...expected.slice(4 * x, 4 * x + 4)],
                });
            }
          }
        } finally {
          ref.setMRT(null);
          setShaderDrawHooks(mat, null);
          bindings.dispose();
          mat.dispose();
          refMat.dispose();
          geo.dispose();
          refGeo.dispose();
          if (captured) base.dispose();
          for (const m of refMeshes) m.dispose?.();
          rt.dispose();
        }
      }
    return rows;
  } finally {
    target.dispose();
    renderer.dispose();
    ref.dispose();
  }
};
document.body.dataset.instancingReady = "yes";
