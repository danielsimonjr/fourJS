import { meshNormalFrames } from "./shader-mesh-normal-frames.mjs";
import { planeGeometry } from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
import { NodeMaterialBuilder, shaderMeshPositions } from "@fourjs/materials";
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
  PerspectiveCamera,
  copyCameraProjection,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  Fn,
  clipSpace,
  modelViewProjection,
  positionGeometry,
  positionLocal,
  positionPrevious,
  positionView,
  positionWorld,
  positionViewDirection,
  positionWorldDirection,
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

async function meshPositionFrames(
  native,
  ref,
  scene,
  rs,
  geo,
  tg,
  out,
  target,
  gpu,
) {
  const results = [];
  const projection = new Matrix4();
  for (const orthographic of [true, false]) {
    const camera = orthographic
      ? new OrthographicCamera({ near: 0.2, far: 15 })
      : new PerspectiveCamera({
          fieldOfView: 0.9,
          aspect: 1,
          autoAspect: false,
          near: 0.2,
          far: 15,
        });
    const tc = orthographic
      ? new T.OrthographicCamera(-1, 1, 1, -1, 0.2, 15)
      : new T.PerspectiveCamera((0.9 * 180) / Math.PI, 1, 0.2, 15);
    camera.position.set(0.1, 0.07, 2.16);
    tc.position.set(0.1, 0.07, 2.16);
    tc.rotation.set(0.04, -0.1, 0.05);
    camera.rotation.set(...tc.quaternion.toArray());
    scene.add(camera);
    rs.add(tc);
    const view = createFullscreenViewport(camera);
    for (const [name, key, reference, override] of [
      ["positionGeometry", "geometry", positionGeometry],
      ["positionLocal", "local", positionLocal],
      ["positionPrevious", "previous", positionPrevious],
      ["positionView", "view", positionView],
      ["positionWorld", "world", positionWorld],
      ["positionWorldDirection", "worldDirection", positionWorldDirection],
      ["positionViewDirection", "viewDirection", positionViewDirection],
      ["clipSpace", "clip", clipSpace],
      ["modelViewProjection", "projected", modelViewProjection],
      ["overrideClip", "clip", clipSpace, true],
      ["overrideProjected", "projected", modelViewProjection, true],
      ["overrideView", "view", positionView, true],
      ["overrideDirection", "viewDirection", positionViewDirection, true],
    ]) {
      const b = new NodeMaterialBuilder(),
        rm = new T.MeshBasicNodeMaterial();
      const offset = [0.17, -0.3, 0.12],
        old = [-0.13, 0.19, -0.23];
      if (override) {
        const coord = b.attribute("position");
        b.output.clipPosition = b.vec4(
          coord.swizzle("xy").multiply(0.75),
          0.4,
          1.2,
        );
        rm.vertexNode = vec4(positionGeometry.xy.mul(0.75), 0.4, 1.2);
      } else {
        b.output.positionOffset = b.constant(offset);
      }
      const authoredPrevious = !orthographic && !override;
      const points = shaderMeshPositions(b, {
        modelView: b.uniform("toView", "mat4"),
        projection: b.uniform("toClip", "mat4"),
        orthographic: Number(orthographic),
        ...(authoredPrevious && {
          local: b.attribute("position").add(offset),
          previous: b.attribute("position").add(old),
        }),
      });
      if (!override)
        rm.positionNode = Fn(() => {
          if (authoredPrevious)
            positionPrevious.assign(positionGeometry.add(vec3(...old)));
          return positionGeometry.add(vec3(...offset));
        })();
      const color = points[key],
        xyz =
          key === "clip" || key === "projected"
            ? color.swizzle("xyz").add(color.swizzle("w").multiply(0.21))
            : color;
      const rxyz =
        key === "clip" || key === "projected"
          ? reference.xyz.add(reference.w.mul(0.21))
          : reference;
      b.output.color = b.vec4(xyz.multiply(0.087).add(0.413), 1);
      rm.fragmentNode = vec4(rxyz.mul(0.087).add(0.413), 1);
      const m = b.build(),
        mesh = new Mesh(geo, m),
        tm = new T.Mesh(tg, rm);
      m.side = "double";
      rm.side = T.DoubleSide;
      const readers = {
        toView: createShaderTransformReader("modelView"),
        toClip: ({ view }) =>
          copyCameraProjection(
            view.camera,
            projection,
            gpu ? "zero-to-one" : "negative-one-to-one",
          ),
      };
      const uniforms = Object.fromEntries(
        m.reflection.uniforms.map(({ name }) => [name, readers[name]]),
      );
      setShaderDrawHooks(m, {
        object: createShaderPropertyUpdates({ uniforms }),
      });
      scene.add(mesh);
      rs.add(tm);
      tm.rotation.set(0.23, -0.38, 0.11);
      mesh.rotation.set(...tm.quaternion.toArray());
      tm.scale.set(1.7, 1.1, 0.83);
      mesh.scale.set(1.7, 1.1, 0.83);
      tm.position.set(-0.09, 0.27, 0.18);
      mesh.position.set(-0.09, 0.27, 0.18);
      try {
        resolveWorldTransforms(scene);
        native.render(scene, [view], undefined, out);
        ref.render(rs, tc);
        results.push({
          name,
          pose: Number(!orthographic),
          col: 0,
          actual: [...new Uint8Array(await native.readPixels(out))],
          expected: [
            ...(await ref.readRenderTargetPixelsAsync(target, 0, 0, 2, 1)),
          ],
        });
      } finally {
        scene.remove(mesh);
        rs.remove(tm);
        setShaderDrawHooks(m, null);
        m.dispose();
        rm.dispose();
      }
    }
    scene.remove(camera);
    rs.remove(tc);
  }
  return results;
}

export async function transformProbe(gpu, normals = false) {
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
    if (normals) return await meshNormalFrames(native, ref, out, target);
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
    frames.push(
      ...(await meshPositionFrames(
        native,
        ref,
        scene,
        rs,
        geo,
        tg,
        out,
        target,
        gpu,
      )),
    );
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
