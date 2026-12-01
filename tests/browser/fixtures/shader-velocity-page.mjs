import * as THREE from "three/webgpu";
import {
  Fn,
  positionGeometry,
  positionPrevious,
  uniform,
  vec4,
  velocity,
} from "three/tsl";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderVelocityBindings,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  Scene,
  Group,
  OrthographicCamera,
  PerspectiveCamera,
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

window.velocityProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const reference = new THREE.WebGPURenderer({ forceWebGL: !gpu });
  await reference.init();
  const target = new RenderTarget({ width: 64, height: 5 }),
    refTarget = new THREE.RenderTarget(64, 5);
  const rows = [];
  try {
    for (const ortho of [true, false]) {
      const referenceVelocity = ortho ? velocity : new THREE.VelocityNode();
      const nativeCamera = ortho
        ? new OrthographicCamera({
            left: -1,
            right: 1,
            bottom: -1,
            top: 1,
            near: 0.1,
            far: 15,
          })
        : new PerspectiveCamera({
            fieldOfView: Math.PI / 3,
            aspect: 1,
            near: 0.1,
            far: 15,
          });
      const refCamera = ortho
        ? new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 15)
        : new THREE.PerspectiveCamera(60, 1, 0.1, 15);
      const scene = new Scene(),
        refScene = new THREE.Scene(),
        group = new Group(),
        refGroup = new THREE.Group();
      scene.add(group);
      refScene.add(refGroup);
      const geometry = planeGeometry({ width: 0.7, height: 1.8 }),
        refGeometry = new THREE.PlaneGeometry(0.7, 1.8);
      const builder = new NodeMaterialBuilder(),
        binding = new ShaderVelocityBindings(builder),
        offset = builder.uniform("localOffset", "vec3"),
        refOffset = uniform(new THREE.Vector3()),
        previousOffset = builder.uniform("previousOffset", "vec3"),
        refPreviousOffset = uniform(new THREE.Vector3());
      builder.output.positionOffset = offset;
      const start = builder.attribute("position");
      const motion = binding.read(start.add(offset), start.add(previousOffset));
      builder.output.color = builder.vec4(
        motion.multiply(1.5).add(0.5),
        0.25,
        1,
      );
      const material = builder.build(),
        refMaterial = new THREE.MeshBasicNodeMaterial();
      refMaterial.positionNode = Fn(() => {
        positionPrevious.assign(positionGeometry.add(refPreviousOffset));
        return positionGeometry.add(refOffset);
      })();
      refMaterial.fragmentNode = vec4(
        referenceVelocity.mul(1.5).add(0.5),
        0.25,
        1,
      );
      setShaderDrawHooks(material, binding.hooks);
      const meshes = [
          new Mesh(geometry, material),
          new Mesh(geometry, material),
        ],
        others = meshes.map(() => new THREE.Mesh(refGeometry, refMaterial));
      group.add(...meshes);
      refGroup.add(...others);
      try {
        const poses = [
          ["initial", 0, 0, 0, 0, 0, 0, 1, false],
          ["object", 0.16, -0.1, 0, 0, 0, 0, 1, false],
          ["settled", 0.16, -0.1, 0, 0, 0, 0, 1, false],
          ["parent", 0.16, -0.1, 0.08, 0.05, 0, 0, 1, false],
          ["camera", 0.16, -0.1, 0.08, 0.05, 0.09, -0.08, 1, false],
          ["lens", 0.16, -0.1, 0.08, 0.05, 0.09, -0.08, 1.22, false],
          ["override", 0.16, -0.1, 0.08, 0.05, 0.09, -0.08, 1.22, true],
          ["unjittered", 0.16, -0.1, 0.08, 0.05, 0.09, -0.08, 1.05, true],
          ["localVertex", 0.16, -0.1, 0.08, 0.05, 0.09, -0.08, 1.05, true],
          ["previousVertex", 0.16, -0.1, 0.08, 0.05, 0.09, -0.08, 1.05, true],
          ["rotation", 0.16, -0.1, 0.08, 0.05, 0.09, -0.08, 1.05, true],
          ["cleared", -0.05, 0.06, 0, -0.025, 0, 0.06, 1, false],
        ];
        for (const [
          phase,
          left,
          right,
          gx,
          gy,
          cx,
          cy,
          zoom,
          override,
        ] of poses) {
          nativeCamera.position.set(cx, cy, 2.25);
          refCamera.position.copy(nativeCamera.position);
          if (ortho) {
            nativeCamera.left = -1 / zoom;
            nativeCamera.right = 1 / zoom;
            nativeCamera.bottom = -1 / zoom;
            nativeCamera.top = 1 / zoom;
          } else
            nativeCamera.fieldOfView =
              2 * Math.atan(Math.tan(Math.PI / 6) / zoom);
          refCamera.zoom = zoom;
          refCamera.updateProjectionMatrix();
          nativeCamera.updateProjectionMatrix();
          if (override) {
            if (!binding.projectionMatrix) {
              binding.projectionMatrix = nativeCamera.projectionMatrix.clone();
              const proj = refCamera.projectionMatrix.clone();
              binding.projectionMatrix.elements[8] += 0.027;
              proj.elements[8] += 0.027;
              referenceVelocity.setProjectionMatrix(proj);
            }
          } else {
            binding.projectionMatrix = null;
            referenceVelocity.setProjectionMatrix(null);
          }
          group.position.set(gx, gy, 0.035);
          refGroup.position.copy(group.position);
          meshes[0].position.set(-0.48 + left, 0.01, 0.03);
          meshes[1].position.set(0.48 + right, -0.03, -0.08);
          for (const [i, m] of meshes.entries()) {
            const angle = phase === "rotation" ? (i === 0 ? 0.22 : -0.19) : 0;
            others[i].rotation.y = angle;
            m.rotation.setFromAxisAngle({ x: 0, y: 1, z: 0 }, angle);
            m.scale.setScalar(phase === "rotation" ? (i === 0 ? 0.9 : 1.1) : 1);
            others[i].scale.copy(m.scale);
            others[i].position.copy(m.position);
          }
          const local =
            phase === "localVertex" ? [0.035, -0.045, 0] : [0, 0, 0];
          material.setUniform("localOffset", local);
          refOffset.value.fromArray(local);
          const previousLocal =
            phase === "previousVertex" ? [0.035, -0.045, 0] : [0, 0, 0];
          material.setUniform("previousOffset", previousLocal);
          refPreviousOffset.value.fromArray(previousLocal);
          resolveWorldTransforms(scene);
          await new Promise((done) => requestAnimationFrame(done));
          renderer.render(
            scene,
            [createFullscreenViewport(nativeCamera)],
            undefined,
            target,
          );
          reference.setRenderTarget(refTarget);
          reference.render(refScene, refCamera);
          const actual = new Uint8Array(await renderer.readPixels(target)),
            expected = await reference.readRenderTargetPixelsAsync(
              refTarget,
              0,
              0,
              64,
              5,
            );
          for (const [side, min, max] of [
            ["left", 0, 31],
            ["right", 32, 63],
          ]) {
            const points = [];
            for (let x = min; x <= max; x++)
              if (expected[(2 * 64 + x) * 4 + 2] === 64) points.push(x);
            if (points.length < 3)
              throw Error("Expected both moving meshes to cover the target");
            for (const q of [0.3, 0.7]) {
              const x = points[Math.floor(points.length * q)],
                start = (2 * 64 + x) * 4;
              rows.push({
                ortho,
                phase,
                side,
                x,
                actual: [...actual.slice(start, start + 4)],
                expected: [...expected.slice(start, start + 4)],
              });
            }
          }
        }
      } finally {
        referenceVelocity.setProjectionMatrix(null);
        setShaderDrawHooks(material, null);
        material.dispose();
        refMaterial.dispose();
        geometry.dispose();
        refGeometry.dispose();
      }
    }
    return rows;
  } finally {
    target.dispose();
    refTarget.dispose();
    renderer.dispose();
    reference.dispose();
  }
};
document.body.dataset.velocityReady = "yes";
