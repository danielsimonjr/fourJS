import * as T from "three/webgpu";
import {
  cameraProjectionMatrix,
  cameraProjectionMatrixInverse,
  cameraViewMatrix,
  cameraWorldMatrix,
  cameraNormalMatrix,
  cameraPosition,
  cameraNear,
  cameraFar,
  cameraIndex,
  cameraViewport,
  vec4,
  vec3,
  float,
} from "three/tsl";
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

const sources = {
  projection: cameraProjectionMatrix,
  inverseProjection: cameraProjectionMatrixInverse,
  view: cameraViewMatrix,
  world: cameraWorldMatrix,
  normal: cameraNormalMatrix,
};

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
  const ref = ortho
    ? new T.OrthographicCamera(-2, 2, 2, -2, options.near, options.far)
    : new T.PerspectiveCamera(60, aspect, options.near, options.far);
  return { native, ref };
}
function move(pair, x, y, z) {
  pair.ref.position.set(x, y, z);
  pair.ref.lookAt(0, 0, 0);
  pair.native.position.set(x, y, z);
  const q = pair.ref.quaternion;
  pair.native.rotation.set(q.x, q.y, q.z, q.w);
  pair.ref.updateMatrixWorld();
}

function material(member, column) {
  const b = new NodeMaterialBuilder(),
    live = new ShaderCameraBindings(b),
    ref = new T.MeshBasicNodeMaterial();
  let value, expected;
  if (member === "planes") {
    value = b.vec4(
      live.read("near"),
      live.read("far").divide(16),
      live.read("index"),
      1,
    );
    expected = vec4(cameraNear, cameraFar.div(16), float(cameraIndex), 1);
  } else if (member === "viewport") {
    value = live.read("viewport").divide(16);
    expected = cameraViewport.div(16);
  } else if (member === "position") {
    value = b.vec4(live.read("position"), 1);
    expected = vec4(cameraPosition, 1);
  } else {
    const dim = member === "normal" ? 3 : 4,
      basis = Array.from({ length: dim }, (_, i) => Number(i === column));
    value = live.read(member).multiply(b.constant(basis));
    expected = sources[member].mul(dim === 3 ? vec3(...basis) : vec4(...basis));
    if (dim === 3) {
      value = b.vec4(value, 1);
      expected = vec4(expected, 1);
    }
  }
  b.output.color = value.multiply(0.085).add(0.5);
  ref.fragmentNode = expected.mul(0.085).add(0.5);
  const native = b.build();
  setShaderDrawHooks(native, { material: live.update });
  return { native, ref, member, column };
}

window.cameraShaderProbe = async (gpu, reversed) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: reversed,
  });
  const reference = new T.WebGPURenderer({
    forceWebGL: !gpu,
    reversedDepthBuffer: reversed,
  });
  await reference.init();
  const width = 32,
    height = 8;
  reference.setSize(width, height, false);
  const target = new RenderTarget({ width, height }),
    rt = new T.RenderTarget(width, height);
  const scene = new Scene(),
    rs = new T.Scene();
  const geo = planeGeometry({ width: 90, height: 90 }),
    rg = new T.PlaneGeometry(90, 90);
  const p = cameras(false, 4),
    o = cameras(true, 4),
    l = cameras(false, 2),
    r = cameras(false, 2);
  const array = new T.ArrayCamera([l.ref, r.ref]);
  array.near = l.ref.near;
  array.far = l.ref.far;
  l.ref.viewport = new T.Vector4(0, 0, 16, height);
  r.ref.viewport = new T.Vector4(16, 0, 16, height);
  for (const pair of [p, o, l, r]) {
    scene.add(pair.native);
    rs.add(pair.ref);
  }
  const materials = [];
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
  const mesh = new Mesh(geo, materials[0].native),
    rm = new T.Mesh(rg, materials[0].ref);
  scene.add(mesh);
  rs.add(rm);
  const rows = [];
  try {
    for (const mode of [
      "perspective",
      "moved",
      "orthographic",
      "array",
      "per-eye",
    ]) {
      let views, rc;
      if (mode === "array" || mode === "per-eye") {
        move(l, -0.8, 0.5, 3.2);
        move(r, 1.5, -0.9, 3.7);
        views = [l, r].map((eye, i) => ({
          ...createFullscreenViewport(eye.native),
          id: "eye" + i,
          ...(mode === "per-eye" && { cameraIndex: i }),
          x: i / 2,
          width: 0.5,
        }));
        rc = array;
      } else {
        const pair = mode === "orthographic" ? o : p;
        move(
          pair,
          mode === "moved" ? 1.2 : -0.6,
          mode === "moved" ? -0.8 : 0.4,
          mode === "orthographic" ? 4.1 : 3.4,
        );
        if (mode === "moved") {
          pair.native.near = pair.ref.near = 0.75;
          pair.native.far = pair.ref.far = 29;
          pair.native.filmOffset = pair.ref.filmOffset = 2.5;
          pair.native.updateProjectionMatrix();
          pair.ref.updateProjectionMatrix();
          pair.native.normalMatrix = new Matrix3().makeRotation(0.53);
          pair.ref.normalMatrix.fromArray(pair.native.normalMatrix.elements);
        }
        views = [createFullscreenViewport(pair.native)];
        rc = pair.ref;
      }
      resolveWorldTransforms(scene);
      for (const mat of materials) {
        mesh.material = mat.native;
        rm.material = mat.ref;
        if (mode !== "per-eye")
          renderer.render(scene, views, undefined, target);
        reference.setRenderTarget(rt);
        reference.render(rs, rc);
        const e = await reference.readRenderTargetPixelsAsync(
          rt,
          0,
          0,
          width,
          height,
        );
        const points = views.length === 2 ? [8, 24] : [16],
          results = [];
        for (const [eye, x] of points.entries()) {
          if (mode === "per-eye")
            renderer.render(scene, [views[eye]], undefined, target);
          const a = new Uint8Array(await renderer.readPixels(target));
          const ai = (x + 2 * width) * 4,
            ei = (x + (gpu ? height - 3 : 2) * width) * 4;
          results.push({
            actual: [...a.slice(ai, ai + 4)],
            expected: [...e.slice(ei, ei + 4)],
          });
        }
        rows.push({ mode, member: mat.member, col: mat.column, results });
      }
    }
    return {
      rows,
      reversed: renderer.reversedDepthBuffer,
      referenceReversed: reference.reversedDepthBuffer,
    };
  } finally {
    for (const { native, ref } of materials) {
      setShaderDrawHooks(native, null);
      native.dispose();
      ref.dispose();
    }
    geo.dispose();
    rg.dispose();
    target.dispose();
    rt.dispose();
    renderer.dispose();
    reference.dispose();
  }
};
document.body.dataset.cameraShader = "ready";
