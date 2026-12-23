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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-velocity-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.velocityProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 64, height: 5 });
  const rows = [];
  try {
    for (const ortho of [true, false]) {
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
      const scene = new Scene(),
        group = new Group();
      scene.add(group);
      const geometry = planeGeometry({ width: 0.7, height: 1.8 });
      const builder = new NodeMaterialBuilder(),
        binding = new ShaderVelocityBindings(builder),
        offset = builder.uniform("localOffset", "vec3"),
        previousOffset = builder.uniform("previousOffset", "vec3");
      builder.output.positionOffset = offset;
      const start = builder.attribute("position");
      const motion = binding.read(start.add(offset), start.add(previousOffset));
      builder.output.color = builder.vec4(
        motion.multiply(1.5).add(0.5),
        0.25,
        1,
      );
      const material = builder.build();
      setShaderDrawHooks(material, binding.hooks);
      const meshes = [
        new Mesh(geometry, material),
        new Mesh(geometry, material),
      ];
      group.add(...meshes);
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
          if (ortho) {
            nativeCamera.left = -1 / zoom;
            nativeCamera.right = 1 / zoom;
            nativeCamera.bottom = -1 / zoom;
            nativeCamera.top = 1 / zoom;
          } else
            nativeCamera.fieldOfView =
              2 * Math.atan(Math.tan(Math.PI / 6) / zoom);
          nativeCamera.updateProjectionMatrix();
          if (override) {
            if (!binding.projectionMatrix) {
              binding.projectionMatrix = nativeCamera.projectionMatrix.clone();
              binding.projectionMatrix.elements[8] += 0.027;
            }
          } else {
            binding.projectionMatrix = null;
          }
          group.position.set(gx, gy, 0.035);
          meshes[0].position.set(-0.48 + left, 0.01, 0.03);
          meshes[1].position.set(0.48 + right, -0.03, -0.08);
          for (const [i, m] of meshes.entries()) {
            const angle = phase === "rotation" ? (i === 0 ? 0.22 : -0.19) : 0;
            m.rotation.setFromAxisAngle({ x: 0, y: 1, z: 0 }, angle);
            m.scale.setScalar(phase === "rotation" ? (i === 0 ? 0.9 : 1.1) : 1);
          }
          const local =
            phase === "localVertex" ? [0.035, -0.045, 0] : [0, 0, 0];
          material.setUniform("localOffset", local);
          const previousLocal =
            phase === "previousVertex" ? [0.035, -0.045, 0] : [0, 0, 0];
          material.setUniform("previousOffset", previousLocal);
          resolveWorldTransforms(scene);
          await new Promise((done) => requestAnimationFrame(done));
          renderer.render(
            scene,
            [createFullscreenViewport(nativeCamera)],
            undefined,
            target,
          );
          const actual = new Uint8Array(await renderer.readPixels(target));
          // The third row holds every sampled pixel.
          const expected = r187("row 2");
          for (const [side, min, max] of [
            ["left", 0, 31],
            ["right", 32, 63],
          ]) {
            const points = [];
            for (let x = min; x <= max; x++)
              if (expected[x * 4 + 2] === 64) points.push(x);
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
                expected: [...expected.slice(x * 4, x * 4 + 4)],
              });
            }
          }
        }
      } finally {
        setShaderDrawHooks(material, null);
        material.dispose();
        geometry.dispose();
      }
    }
    return rows;
  } finally {
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.velocityReady = "yes";
