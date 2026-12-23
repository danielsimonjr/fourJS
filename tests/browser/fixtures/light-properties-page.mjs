import { parseThreeObject } from "fourJS";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderLightBindings,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/light-properties-page.json" with { type: "json" };

const recorded = recordedPage(recording);

// Each light is imported at its first pose, then moved to the second.
const poses = [
  { light: [1, 2, 3], parent: [0.15, -0.3, 0.2], target: [-0.2, 0.4, -0.7] },
  {
    light: [-0.3, 1.1, 1.9],
    parent: [0.32, -0.15, 0.4],
    target: [0.1, -0.4, 0.3],
  },
];
const points = [
  [17, 1],
  [37, 2],
];

window.lightPropertyProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 64, height: 4 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  const geometry = planeGeometry({ width: 5, height: 5 });
  const rows = [];
  try {
    for (const kind of ["PointLight", "SpotLight", "DirectionalLight"]) {
      const targeted = kind !== "PointLight";
      const source = r187("source");
      const asset = parseThreeObject(source.scene);
      const emitter = asset.nodes.get(source.light),
        builder = new NodeMaterialBuilder(),
        binding = new ShaderLightBindings(builder, emitter);
      const mode = builder.uniform("lightMode", "float"),
        sample = [0.3, -0.1, 0.4];
      const modes = [];
      const push3 = (label, value) =>
        modes.push([label, builder.vec4(value, 1)]);
      push3("position", binding.read("position"));
      push3("viewPosition", binding.read("viewPosition"));
      if (targeted) {
        push3("targetPosition", binding.read("targetPosition"));
        push3("targetDirection", binding.read("targetDirection"));
      }
      const matrix = binding.read("shadowMatrix");
      for (let i = 0; i < 4; i++) {
        const basis = [0, 1, 2, 3].map((j) => Number(i === j));
        modes.push(["matrix" + i, matrix.multiply(basis)]);
      }
      push3("project", binding.projectionUV(builder.constant(sample)));
      push3("projectMesh", binding.projectionUV());
      let selected = modes[0][1];
      for (let i = 1; i < modes.length; i++) {
        selected = mode.compare("==", i).choose(modes[i][1], selected);
      }
      builder.output.color = selected
        .divide(selected.abs().add(1))
        .multiply(0.45)
        .add(0.5);
      const material = builder.build();
      const mesh = new Mesh(geometry, material);
      mesh.position.x = 0.21;
      asset.root.add(mesh);
      setShaderDrawHooks(material, { material: binding.update });
      try {
        for (let phase = 0; phase < 2; phase++) {
          const pose = poses[phase];
          emitter.position.set(...pose.light);
          asset.nodes.get(source.parent).position.set(...pose.parent);
          if (targeted)
            asset.nodes.get(source.target).position.set(...pose.target);
          camera.position.set(phase ? 0.15 : -0.12, phase ? 0.1 : -0.05, 2);
          const rotation = phase ? 0.17 : -0.08;
          camera.rotation.setFromAxisAngle({ x: 0, y: 0, z: 1 }, rotation);
          resolveWorldTransforms(asset.root);
          for (const [i, [label]] of modes.entries()) {
            material.setUniform("lightMode", i);
            renderer.render(
              asset.root,
              [createFullscreenViewport(camera)],
              undefined,
              target,
            );
            const pixels = new Uint8Array(await renderer.readPixels(target)),
              samples = r187("samples");
            for (const [sample, [x, y]] of points.entries()) {
              const offset = (y * 64 + x) * 4;
              rows.push({
                kind,
                label,
                phase,
                x,
                y,
                actual: [...pixels.slice(offset, offset + 4)],
                expected: samples[sample],
              });
            }
          }
        }
      } finally {
        setShaderDrawHooks(material, null);
        material.dispose();
        asset.dispose();
      }
    }
    return rows;
  } finally {
    target.dispose();
    geometry.dispose();
    renderer.dispose();
  }
};
document.body.dataset.lightProperties = "ready";
