import { planeGeometry } from "@fourjs/geometry";
import { Matrix3 } from "@fourjs/math";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderCameraBindings,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/camera-shader-page.json" with { type: "json" };

const recorded = recordedPage(recording);

function cameras(ortho, aspect) {
  const options = { near: 0.45, far: 22 };
  const native = ortho
    ? new OrthographicCamera({
        ...options,
        left: -2,
        right: 2,
        top: 2,
        bottom: -2,
      })
    : new PerspectiveCamera({
        ...options,
        fieldOfView: Math.PI / 3,
        aspect,
        autoAspect: false,
      });
  return native;
}

const environmentMembers = [
  "reflectView",
  "refractView",
  "reflectWorld",
  "refractWorld",
];
// Both sides use the same shading normal and position offset.
const environmentNormal = [0.49, -0.34, 0.71];
const environmentOffset = [0.13, -0.08, 0.24];

function environmentMaterial(member, custom) {
  const b = new NodeMaterialBuilder();
  const refract = member.startsWith("refract");
  if (custom) b.output.positionOffset = b.constant(environmentOffset);
  const ray = b.cubeDirection(
    refract ? b.uniform("eta", "float") : undefined,
    member.endsWith("World") ? "world" : "view",
    custom
      ? {
          position: b.attribute("position").add(environmentOffset),
          // Normalizing a small nonzero shading normal preserves its direction.
          normalView: b.constant(environmentNormal).multiply(1e-13),
        }
      : {},
  );
  b.output.color = b.vec4(ray.multiply(0.4).add(0.5), 1);
  const native = b.build(refract ? { uniforms: { eta: 0.8 } } : {});
  native.side = "double";
  return { native, member, column: Number(custom), refract };
}

function material(member, column) {
  const b = new NodeMaterialBuilder(),
    live = new ShaderCameraBindings(b);
  let value;
  if (member === "planes") {
    value = b.vec4(
      live.read("near"),
      live.read("far").divide(16),
      live.read("index"),
      1,
    );
  } else if (member === "viewport") {
    value = live.read("viewport").divide(16);
  } else if (member === "position") {
    value = b.vec4(live.read("position"), 1);
  } else {
    const dim = member === "normal" ? 3 : 4,
      basis = Array.from({ length: dim }, (_, i) => Number(i === column));
    value = live.read(member).multiply(b.constant(basis));
    if (dim === 3) value = b.vec4(value, 1);
  }
  b.output.color = value.multiply(0.085).add(0.5);
  const native = b.build();
  setShaderDrawHooks(native, { material: live.update });
  return { native, member, column };
}

window.cameraShaderProbe = async (gpu, reversed, environment = false) => {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${reversed} ${environment}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: reversed,
  });
  const width = 32,
    height = 8;
  const target = new RenderTarget({ width, height });
  const scene = new Scene();
  const geo = planeGeometry({ width: 90, height: 90 });
  const p = cameras(false, 4),
    o = cameras(true, 4),
    l = cameras(false, 2),
    r = cameras(false, 2);
  scene.add(p, o, l, r);
  function move(camera, x, y, z) {
    camera.position.set(x, y, z);
    // The rotation of r187's lookAt(0, 0, 0).
    camera.rotation.set(...r187("rotation"));
  }
  const materials = [];
  if (environment) {
    for (const member of environmentMembers)
      for (const custom of [false, true])
        materials.push(environmentMaterial(member, custom));
  } else
    for (const name of [
      "projection",
      "inverseProjection",
      "view",
      "world",
      "normal",
      "position",
      "planes",
      "viewport",
    ])
      for (
        let col = 0;
        col <
        (["position", "planes", "viewport"].includes(name)
          ? 1
          : name === "normal"
            ? 3
            : 4);
        col++
      )
        materials.push(material(name, col));
  const mesh = new Mesh(geo, materials[0].native);
  scene.add(mesh);
  if (environment) {
    const normal = r187("normal");
    for (let i = 0; i < geo.normals.length; i += 3) geo.normals.set(normal, i);
    mesh.rotation.set(...r187("mesh rotation"));
    mesh.scale.set(1.3, 0.8, 0.7);
  }
  const rows = [];
  try {
    for (const mode of [
      "perspective",
      "moved",
      "orthographic",
      "array",
      "per-eye",
      ...(environment ? ["back"] : []),
    ]) {
      let views;
      if (mode === "array" || mode === "per-eye") {
        move(l, -0.8, 0.5, 3.2);
        move(r, 1.5, -0.9, 3.7);
        views = [l, r].map((eye, i) => ({
          ...createFullscreenViewport(eye),
          id: "eye" + i,
          ...(mode === "per-eye" && { cameraIndex: i }),
          x: i / 2,
          width: 0.5,
        }));
      } else {
        const camera = mode === "orthographic" ? o : p;
        move(
          camera,
          mode === "moved" ? 1.2 : -0.6,
          mode === "moved" ? -0.8 : 0.4,
          mode === "orthographic" ? 4.1 : mode === "back" ? -3.4 : 3.4,
        );
        if (mode === "moved") {
          camera.near = 0.75;
          camera.far = 29;
          camera.filmOffset = 2.5;
          camera.updateProjectionMatrix();
          camera.normalMatrix = new Matrix3().makeRotation(0.53);
        }
        views = [createFullscreenViewport(camera)];
      }
      if (environment)
        views = views.map((view) => ({ ...view, clearColor: [0, 0, 0, 0] }));
      resolveWorldTransforms(scene);
      for (const [index, mat] of materials.entries()) {
        if (mat.refract) {
          const eta =
            mode === "orthographic" ? 1.8 : mode === "moved" ? 0.48 : 0.86;
          mat.native.setUniform("eta", eta);
        }
        mesh.material = mat.native;
        if (mode !== "per-eye")
          renderer.render(scene, views, undefined, target);
        const capture = () =>
          renderer.readPixels(target).then((bytes) => new Uint8Array(bytes));
        const sharedFrame = mode === "per-eye" ? null : await capture();
        const points =
            views.length === 2 ? [8, 24] : environment ? [11, 16, 22] : [16],
          results = [];
        const expected = r187(`${mode} ${mat.member} ${mat.column}`);
        for (const [eye, x] of points.entries()) {
          if (mode === "per-eye")
            renderer.render(scene, [views[eye]], undefined, target);
          const a = sharedFrame ?? (await capture());
          const ai = (x + 2 * width) * 4;
          results.push({
            actual: [...a.slice(ai, ai + 4)],
            expected: expected[eye],
          });
        }
        rows.push({ mode, member: mat.member, col: mat.column, results });
      }
    }
    return {
      rows,
      reversed: renderer.reversedDepthBuffer,
      referenceReversed: r187("reversed"),
    };
  } finally {
    for (const { native } of materials) {
      setShaderDrawHooks(native, null);
      native.dispose();
    }
    geo.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.cameraShader = "ready";
