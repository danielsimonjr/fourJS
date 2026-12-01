import * as T from "three/webgpu";
import { uv, positionGeometry, vec4, uniform, billboarding } from "three/tsl";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, shaderBillboard } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  Scene,
  PerspectiveCamera,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
window.billboardProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  const size = 48,
    target = new RenderTarget({ width: size, height: size }),
    rt = new T.RenderTarget(size, size);
  const geom = planeGeometry({ width: 1.3, height: 1.1 });
  // Exercise the forward column as well as the plane's two primary axes.
  geom.positions[2] = 0.35;
  geom.positions[5] = 0.12;
  const rg = new T.BufferGeometry();
  rg.setAttribute("position", new T.BufferAttribute(geom.positions, 3));
  rg.setAttribute("uv", new T.BufferAttribute(geom.uvs, 2));
  rg.setIndex(new T.BufferAttribute(geom.indices, 1));
  const location = new T.Vector3(0.1, -0.15, -0.1),
    out = [];
  try {
    for (const ortho of [false, true]) {
      const camera = ortho
        ? new OrthographicCamera({
            left: -1.9,
            right: 1.4,
            top: 1.4,
            bottom: -1.8,
            near: 0.1,
            far: 10,
          })
        : new PerspectiveCamera({
            fieldOfView: Math.PI / 3,
            near: 0.1,
            far: 10,
            filmOffset: 1.8,
            autoAspect: false,
          });
      const rc = ortho
        ? new T.OrthographicCamera(-1.9, 1.4, 1.4, -1.8, 0.1, 10)
        : new T.PerspectiveCamera(60, 1, 0.1, 10);
      if (!ortho) {
        rc.filmOffset = 1.8;
        rc.updateProjectionMatrix();
      }
      rc.position.set(1.4, 0.85, 2.7);
      rc.lookAt(0, 0, 0);
      rc.rotateZ(0.18);
      camera.position.set(rc.position.x, rc.position.y, rc.position.z);
      camera.rotation.set(
        rc.quaternion.x,
        rc.quaternion.y,
        rc.quaternion.z,
        rc.quaternion.w,
      );
      const scene = new Scene().add(camera),
        rs = new T.Scene().add(rc);
      for (const [mode, options, override] of [
        ["default", {}, false],
        ["none", { horizontal: false }, false],
        ["vertical", { horizontal: false, vertical: true }, false],
        ["both", { vertical: true }, false],
        ["spin", { horizontalRotation: true }, false],
        ["center", { horizontalRotation: true }, true],
        ["flat", { vertical: true }, true],
        ["clip-only", {}, false],
      ]) {
        const b = new NodeMaterialBuilder();
        b.output.color = b.vec4(b.uv(), 0.64, 1);
        b.output.clipPosition =
          mode === "clip-only"
            ? b.vec4(b.attribute("position").multiply(0.7), 1)
            : shaderBillboard(b, {
                ...options,
                ...(override && { position: b.uniform("center", "vec3") }),
              });
        const mat = b.build(),
          rm = new T.MeshBasicNodeMaterial();
        mat.side = "double";
        rm.side = T.DoubleSide;
        if (override)
          mat.setUniform("center", [location.x, location.y, location.z]);
        rm.fragmentNode = vec4(uv(), 0.64, 1);
        rm.vertexNode =
          mode === "clip-only"
            ? vec4(positionGeometry.mul(0.7), 1)
            : billboarding({
                ...options,
                ...(override && { position: uniform(location) }),
              });
        const mesh = new Mesh(geom, mat),
          rmesh = new T.Mesh(rg, rm);
        rmesh.frustumCulled = false;
        mesh.scale.set(1.05, 0.62, mode === "flat" ? 0 : 1.45);
        rmesh.scale.set(mesh.scale.x, mesh.scale.y, mesh.scale.z);
        rmesh.rotation.set(0.58, -0.41, 0.2);
        mesh.rotation.set(
          rmesh.quaternion.x,
          rmesh.quaternion.y,
          rmesh.quaternion.z,
          rmesh.quaternion.w,
        );
        mesh.position.set(override ? 20 : 0.35, 0.15, 0);
        rmesh.position.set(mesh.position.x, 0.15, 0);
        scene.add(mesh);
        rs.add(rmesh);
        try {
          resolveWorldTransforms(scene);
          renderer.render(
            scene,
            [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
            undefined,
            target,
          );
          ref.setRenderTarget(rt);
          ref.setClearColor(0, 1);
          ref.render(rs, rc);
          const actual = new Uint8Array(await renderer.readPixels(target)),
            expected = await ref.readRenderTargetPixelsAsync(
              rt,
              0,
              0,
              size,
              size,
            );
          let pixels = 0,
            maskError = 0,
            max = 0,
            hash = 0;
          for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
              const j = 4 * (x + size * y),
                k = 4 * (x + size * (gpu ? size - y - 1 : y));
              if (actual[j + 2] > 0 !== expected[k + 2] > 0) {
                maskError++;
                continue;
              }
              if (expected[k + 2]) {
                pixels++;
                hash = (hash * 31 + x + size * y) >>> 0;
                for (let c = 0; c < 3; c++)
                  max = Math.max(
                    max,
                    Math.abs(actual[j + c] - expected[k + c]),
                  );
              }
            }
          out.push({ ortho, mode, pixels, maskError, max, hash });
        } finally {
          scene.remove(mesh);
          rs.remove(rmesh);
          mat.dispose();
          rm.dispose();
        }
      }
    }
    return out;
  } finally {
    geom.dispose();
    rg.dispose();
    target.dispose();
    rt.dispose();
    renderer.dispose();
    ref.dispose();
  }
};
document.body.dataset.billboardShader = "ready";
