import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  createShaderPropertyUpdates,
  createShaderTransformReader,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Node,
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  vec3,
  vec4,
  uniform,
  objectPosition,
  objectDirection,
  objectRadius,
  objectScale,
  objectViewPosition,
  objectWorldMatrix,
  modelPosition,
  modelDirection,
  modelRadius,
  modelScale,
  modelViewPosition,
  modelWorldMatrix,
  modelWorldMatrixInverse,
  modelNormalMatrix,
  modelViewMatrix,
  mediumpModelViewMatrix,
  highpModelViewMatrix,
  highpModelNormalViewMatrix,
} from "three/tsl";

export async function transformProbe(gpu) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    forceWebGL: !gpu,
    canvas: document.createElement("canvas"),
  });
  await ref.init();
  const out = new RenderTarget({ width: 2, height: 1 }),
    target = new T.RenderTarget(2, 1);
  ref.setSize(2, 1);
  ref.setRenderTarget(target);
  const scene = new Scene(),
    rs = new T.Scene(),
    camera = new OrthographicCamera({ near: 0.1, far: 20 }),
    tc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  const view = createFullscreenViewport(camera);
  const root = new Node(),
    source = new Node(),
    rr = new T.Group(),
    ts = new T.Object3D();
  const geo = planeGeometry({ width: 4, height: 4 }),
    tg = new T.PlaneGeometry(4, 4);
  root.add(source);
  scene.add(root, camera);
  rr.add(ts);
  rs.add(rr, tc);
  const frames = [];
  try {
    for (const [name, member, type, refNode, explicit, shaderView] of [
      ["objectPosition", "position", "vec3", objectPosition(ts), true],
      ["objectDirection", "direction", "vec3", objectDirection(ts), true],
      ["objectRadius", "radius", "float", objectRadius(ts), true],
      ["objectScale", "scale", "vec3", objectScale(ts), true],
      [
        "objectViewPosition",
        "viewPosition",
        "vec3",
        objectViewPosition(ts),
        true,
      ],
      ["objectWorldMatrix", "world", "mat4", objectWorldMatrix(ts), true],
      ["modelPosition", "position", "vec3", modelPosition],
      ["modelDirection", "direction", "vec3", modelDirection],
      ["modelRadius", "radius", "float", modelRadius],
      ["modelScale", "scale", "vec3", modelScale],
      ["modelViewPosition", "viewPosition", "vec3", modelViewPosition],
      ["modelWorldMatrix", "world", "mat4", modelWorldMatrix],
      [
        "modelWorldMatrixInverse",
        "inverseWorld",
        "mat4",
        modelWorldMatrixInverse,
      ],
      ["modelNormalMatrix", "normal", "mat3", modelNormalMatrix],
      ["modelViewMatrix", "modelView", "mat4", modelViewMatrix, false, true],
      [
        "mediumpModelViewMatrix",
        "modelView",
        "mat4",
        mediumpModelViewMatrix,
        false,
        true,
      ],
      ["highpModelViewMatrix", "modelView", "mat4", highpModelViewMatrix],
      [
        "highpModelNormalViewMatrix",
        "normalView",
        "mat3",
        highpModelNormalViewMatrix,
      ],
    ]) {
      const b = new NodeMaterialBuilder(),
        cols = type === "mat4" ? 4 : type === "mat3" ? 3 : 1;
      const read = shaderView
        ? b.uniform("viewTransform", "mat4").multiply(b.modelMatrix())
        : b.uniform("metric", type);
      const referenceMaterial = new T.MeshBasicNodeMaterial();
      const basis = cols === 4 ? new T.Vector4() : new T.Vector3();
      const v =
        cols > 1
          ? read.multiply(b.uniform("basis", cols === 4 ? "vec4" : "vec3"))
          : read;
      const rv = cols > 1 ? refNode.mul(uniform(basis)) : refNode;
      const xyz =
        type === "float" ? b.vec3(v, v, v) : cols === 4 ? v.swizzle("xyz") : v;
      const trgb = type === "float" ? vec3(rv) : cols === 4 ? rv.xyz : rv;
      b.output.color = b.vec4(xyz.multiply(0.061).add(0.43), 1);
      referenceMaterial.fragmentNode = vec4(trgb.mul(0.061).add(0.43), 1);
      const material = b.build(),
        mesh = new Mesh(geo, material),
        tm = new T.Mesh(tg, referenceMaterial);
      material.side = "double";
      referenceMaterial.side = T.DoubleSide;
      setShaderDrawHooks(material, {
        object: createShaderPropertyUpdates({
          uniforms: shaderView
            ? { viewTransform: ({ view }) => view.camera.viewMatrix }
            : {
                metric: createShaderTransformReader(
                  member,
                  explicit ? source : undefined,
                ),
              },
        }),
      });
      scene.add(mesh);
      rs.add(tm);
      try {
        for (let pose = 0; pose < 2; pose++) {
          mesh.position.set(0.13 + pose * 0.11, -0.23, 0.37 + 0.19 * pose);
          tm.position.set(mesh.position.x, mesh.position.y, mesh.position.z);
          root.position.set(0.75, -0.2, 0.35);
          rr.position.set(0.75, -0.2, 0.35);
          source.position.set(0.15, -0.65 + 0.17 * pose, 0.25);
          ts.position.set(
            source.position.x,
            source.position.y,
            source.position.z,
          );
          tc.position.set(0.07, 0.09, 2.16 + 0.32 * pose);
          camera.position.set(tc.position.x, tc.position.y, tc.position.z);
          tc.rotation.set(0, 0.07 + 0.08 * pose, 0.03);
          camera.rotation.set(...tc.quaternion.toArray());
          tm.rotation.set(0.12, 0.28 * pose + 0.09, -0.16);
          mesh.rotation.set(...tm.quaternion.toArray());
          ts.rotation.set(0.43, 0.18 + 0.33 * pose, 0.25);
          source.rotation.set(...ts.quaternion.toArray());
          tm.scale.set(1.13 + 0.3 * pose, 1.75, 1.07 + pose * 0.9);
          mesh.scale.set(...tm.scale.toArray());
          ts.scale.set(1.3, 1.2 + pose * 0.85, 1.1);
          source.scale.set(...ts.scale.toArray());
          resolveWorldTransforms(scene);
          for (let col = 0; col < cols; col++) {
            if (cols > 1) {
              const unit = Array.from({ length: cols }, (_, i) =>
                i === col ? 1 : 0,
              );
              material.setUniform("basis", unit);
              basis.fromArray(unit);
            }
            native.render(scene, [view], undefined, out);
            ref.render(rs, tc);
            frames.push({
              name,
              col,
              pose,
              actual: [...new Uint8Array(await native.readPixels(out))],
              expected: [
                ...(await ref.readRenderTargetPixelsAsync(target, 0, 0, 2, 1)),
              ],
            });
          }
        }
      } finally {
        scene.remove(mesh);
        rs.remove(tm);
        setShaderDrawHooks(material, null);
        material.dispose();
        referenceMaterial.dispose();
      }
    }
    return frames;
  } finally {
    geo.dispose();
    tg.dispose();
    out.dispose();
    target.dispose();
    native.dispose();
    await ref.dispose();
  }
}
window.transformProbe = transformProbe;
document.body.dataset.shaderTransforms = "ready";
