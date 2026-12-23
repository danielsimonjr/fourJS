import {
  Mesh,
  ShaderMaterialProperties,
  Texture,
  setEnvironmentLight,
  setShaderDrawHooks,
} from "@fourjs/render";
import { StandardMaterial, NodeMaterialBuilder } from "@fourjs/materials";
import { resolveWorldTransforms } from "@fourjs/scene";

import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-material-environment.json" with { type: "json" };
const recorded = recordedPage(recording);

export async function materialEnvironmentFrames({
  backend,
  renderer,
  scene,
  view,
  target,
  geometry,
}) {
  const r187 = recorded.inOrder(backend);
  const b = new NodeMaterialBuilder(),
    source = new StandardMaterial(),
    details = {};
  const props = new ShaderMaterialProperties(b, source, details);
  const axis = b.uniform("axis", "vec4"),
    mode = b.uniform("scalarMode", "float");
  b.output.color = mode.choose(
    b.vec4(
      props.read("environmentIntensity").divide(4),
      props.read("refractionRatio"),
      0.2,
      1,
    ),
    props.read("environmentRotation").multiply(axis).multiply(0.24).add(0.5),
  );
  const mat = b.build();
  setShaderDrawHooks(mat, { object: props.update });
  const mesh = new Mesh(geometry, mat);
  scene.add(mesh);
  resolveWorldTransforms(scene);
  const pixel = new Uint8Array([90, 75, 25, 255]);
  const cube = new Texture({
    dimension: "cube",
    width: 1,
    height: 1,
    data: Uint8Array.from(
      Array.from({ length: 6 }, () => Array.from(pixel)).flat(),
    ),
  });
  const results = [];
  const phases = [
    ["default", "empty", false, 1, 1],
    ["untextured scene", "empty", false, 0.7, 1.1],
    ["scene texture", "cube", false, 1.8, 0.9],
    ["material map", "cube", true, 1.1, 0.5],
    ["updated override", "cube", true, 2.1, 1.5],
    ["restored scene", "cube", false, 2.1, 1.5],
    ["procedural environment", "node", false, 0.8, 1.5],
    ["cleared", "empty", false, 1.2, 0.85],
  ];
  try {
    for (const [
      index,
      [name, kind, overrides, intensity, materialIntensity],
    ] of phases.entries()) {
      const materialRotation = {
        x: 0.4 + index / 10,
        y: -0.3,
        z: 0.52,
        order: "YZX",
      };
      const sceneRotation = {
        x: -0.47,
        y: 0.68,
        z: 0.16 - index / 20,
        order: "ZXY",
      };
      setEnvironmentLight(
        scene,
        kind === "empty" ? null : cube,
        intensity,
        sceneRotation,
      );
      details.environmentMap = overrides ? cube : null;
      details.environmentIntensity = materialIntensity;
      if (index) {
        details.refractionRatio = 0.35 + index / 15;
        details.environmentRotation = materialRotation;
      }
      for (let column = -1; column < 4; column++) {
        const axis = [0, 1, 2, 3].map((i) => Number(i === column));
        mat.setUniform("axis", axis);
        mat.setUniform("scalarMode", Number(column < 0));
        renderer.render(scene, [view], undefined, target);
        results.push({
          name,
          column,
          actual: [...new Uint8Array(await renderer.readPixels(target))],
          expected: r187(name),
        });
      }
    }
    return results;
  } finally {
    setShaderDrawHooks(mat, null);
    scene.remove(mesh);
    setEnvironmentLight(scene, null);
    props.dispose();
    for (const resource of [source, mat, cube]) resource.dispose();
  }
}
