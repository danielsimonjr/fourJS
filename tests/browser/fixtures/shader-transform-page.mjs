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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-transform-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function meshPositionFrames(native, scene, geo, out, gpu) {
  const r187 = recorded.inOrder(`${gpu ? "webgpu" : "webgl"} positions`);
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
    camera.position.set(0.1, 0.07, 2.16);
    camera.rotation.set(...r187("camera rotation"));
    scene.add(camera);
    const view = createFullscreenViewport(camera);
    for (const [name, key, override] of [
      ["positionGeometry", "geometry"],
      ["positionLocal", "local"],
      ["positionPrevious", "previous"],
      ["positionView", "view"],
      ["positionWorld", "world"],
      ["positionWorldDirection", "worldDirection"],
      ["positionViewDirection", "viewDirection"],
      ["clipSpace", "clip"],
      ["modelViewProjection", "projected"],
      ["overrideClip", "clip", true],
      ["overrideProjected", "projected", true],
      ["overrideView", "view", true],
      ["overrideDirection", "viewDirection", true],
    ]) {
      const b = new NodeMaterialBuilder();
      const offset = [0.17, -0.3, 0.12],
        old = [-0.13, 0.19, -0.23];
      if (override) {
        const coord = b.attribute("position");
        b.output.clipPosition = b.vec4(
          coord.swizzle("xy").multiply(0.75),
          0.4,
          1.2,
        );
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
      const color = points[key],
        xyz =
          key === "clip" || key === "projected"
            ? color.swizzle("xyz").add(color.swizzle("w").multiply(0.21))
            : color;
      b.output.color = b.vec4(xyz.multiply(0.087).add(0.413), 1);
      const m = b.build(),
        mesh = new Mesh(geo, m);
      m.side = "double";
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
      mesh.rotation.set(...r187("mesh rotation"));
      mesh.scale.set(1.7, 1.1, 0.83);
      mesh.position.set(-0.09, 0.27, 0.18);
      try {
        resolveWorldTransforms(scene);
        native.render(scene, [view], undefined, out);
        results.push({
          name,
          pose: Number(!orthographic),
          col: 0,
          actual: [...new Uint8Array(await native.readPixels(out))],
          expected: r187(name),
        });
      } finally {
        scene.remove(mesh);
        setShaderDrawHooks(m, null);
        m.dispose();
      }
    }
    scene.remove(camera);
  }
  return results;
}

export async function transformProbe(gpu, normals = false) {
  const r187 = recorded.inOrder(`${gpu ? "webgpu" : "webgl"} transforms`);
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const out = new RenderTarget({ width: 2, height: 1 });
  const scene = new Scene(),
    camera = new OrthographicCamera({ near: 0.1, far: 20 });
  const view = createFullscreenViewport(camera);
  const root = new Node(),
    source = new Node();
  const geo = planeGeometry({ width: 4, height: 4 });
  root.add(source);
  scene.add(root, camera);
  const frames = [];
  try {
    if (normals) return await meshNormalFrames(native, out, gpu);
    for (const [name, member, type, explicit, shaderView] of [
      ["objectPosition", "position", "vec3", true],
      ["objectDirection", "direction", "vec3", true],
      ["objectRadius", "radius", "float", true],
      ["objectScale", "scale", "vec3", true],
      ["objectViewPosition", "viewPosition", "vec3", true],
      ["objectWorldMatrix", "world", "mat4", true],
      ["modelPosition", "position", "vec3"],
      ["modelDirection", "direction", "vec3"],
      ["modelRadius", "radius", "float"],
      ["modelScale", "scale", "vec3"],
      ["modelViewPosition", "viewPosition", "vec3"],
      ["modelWorldMatrix", "world", "mat4"],
      ["modelWorldMatrixInverse", "inverseWorld", "mat4"],
      ["modelNormalMatrix", "normal", "mat3"],
      ["modelViewMatrix", "modelView", "mat4", false, true],
      ["mediumpModelViewMatrix", "modelView", "mat4", false, true],
      ["highpModelViewMatrix", "modelView", "mat4"],
      ["highpModelNormalViewMatrix", "normalView", "mat3"],
    ]) {
      const b = new NodeMaterialBuilder(),
        cols = type === "mat4" ? 4 : type === "mat3" ? 3 : 1;
      const read = shaderView
        ? b.uniform("viewTransform", "mat4").multiply(b.modelMatrix())
        : b.uniform("metric", type);
      const v =
        cols > 1
          ? read.multiply(b.uniform("basis", cols === 4 ? "vec4" : "vec3"))
          : read;
      const xyz =
        type === "float" ? b.vec3(v, v, v) : cols === 4 ? v.swizzle("xyz") : v;
      b.output.color = b.vec4(xyz.multiply(0.061).add(0.43), 1);
      const material = b.build(),
        mesh = new Mesh(geo, material);
      material.side = "double";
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
      try {
        for (let pose = 0; pose < 2; pose++) {
          mesh.position.set(0.13 + pose * 0.11, -0.23, 0.37 + 0.19 * pose);
          root.position.set(0.75, -0.2, 0.35);
          source.position.set(0.15, -0.65 + 0.17 * pose, 0.25);
          camera.position.set(0.07, 0.09, 2.16 + 0.32 * pose);
          camera.rotation.set(...r187("camera rotation"));
          mesh.rotation.set(...r187("mesh rotation"));
          source.rotation.set(...r187("source rotation"));
          mesh.scale.set(1.13 + 0.3 * pose, 1.75, 1.07 + pose * 0.9);
          source.scale.set(1.3, 1.2 + pose * 0.85, 1.1);
          resolveWorldTransforms(scene);
          for (let col = 0; col < cols; col++) {
            if (cols > 1) {
              const unit = Array.from({ length: cols }, (_, i) =>
                i === col ? 1 : 0,
              );
              material.setUniform("basis", unit);
            }
            native.render(scene, [view], undefined, out);
            frames.push({
              name,
              col,
              pose,
              actual: [...new Uint8Array(await native.readPixels(out))],
              expected: r187(name),
            });
          }
        }
      } finally {
        scene.remove(mesh);
        setShaderDrawHooks(material, null);
        material.dispose();
      }
    }
    frames.push(...(await meshPositionFrames(native, scene, geo, out, gpu)));
    return frames;
  } finally {
    geo.dispose();
    out.dispose();
    native.dispose();
  }
}
window.transformProbe = transformProbe;
document.body.dataset.shaderTransforms = "ready";
