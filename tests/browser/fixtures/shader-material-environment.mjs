import * as T from "three/webgpu";
import {
  materialEnvIntensity,
  materialEnvRotation,
  materialRefractionRatio,
  uniform,
  vec3,
  vec4,
} from "three/tsl";
import {
  Mesh,
  ShaderMaterialProperties,
  Texture,
  setEnvironmentLight,
  setShaderDrawHooks,
} from "@fourjs/render";
import { StandardMaterial, NodeMaterialBuilder } from "@fourjs/materials";
import { resolveWorldTransforms } from "@fourjs/scene";

export async function materialEnvironmentFrames({
  renderer,
  ref,
  scene,
  rs,
  view,
  tc,
  target,
  rt,
  geometry,
  referenceGeometry,
}) {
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
  const mat = b.build(),
    oracle = new T.MeshPhysicalNodeMaterial();
  const select = uniform(0),
    basis = uniform(new T.Vector4());
  oracle.fragmentNode = select
    .greaterThan(0)
    .select(
      vec4(materialEnvIntensity.div(4), materialRefractionRatio, 0.2, 1),
      materialEnvRotation.mul(basis).mul(0.24).add(0.5),
    );
  setShaderDrawHooks(mat, { object: props.update });
  const mesh = new Mesh(geometry, mat),
    other = new T.Mesh(referenceGeometry, oracle);
  scene.add(mesh);
  rs.add(other);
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
  const faces = Array.from({ length: 6 }, () => new T.DataTexture(pixel, 1, 1));
  const refCube = new T.CubeTexture(faces);
  refCube.needsUpdate = true;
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
      rs.environment = kind === "cube" ? refCube : null;
      rs.environmentNode = kind === "node" ? vec3(0.35) : null;
      rs.environmentIntensity = intensity;
      rs.environmentRotation.set(
        sceneRotation.x,
        sceneRotation.y,
        sceneRotation.z,
        sceneRotation.order,
      );
      details.environmentMap = overrides ? cube : null;
      details.environmentIntensity = oracle.envMapIntensity = materialIntensity;
      oracle.envMap = overrides ? refCube : null;
      if (index) {
        details.refractionRatio = oracle.refractionRatio = 0.35 + index / 15;
        details.environmentRotation = materialRotation;
        oracle.envMapRotation.set(
          materialRotation.x,
          materialRotation.y,
          materialRotation.z,
          materialRotation.order,
        );
      } else oracle.refractionRatio = 0.98;
      oracle.needsUpdate = true;
      for (let column = -1; column < 4; column++) {
        const axis = [0, 1, 2, 3].map((i) => Number(i === column));
        mat.setUniform("axis", axis);
        mat.setUniform("scalarMode", Number(column < 0));
        basis.value.fromArray(axis);
        select.value = Number(column < 0);
        renderer.render(scene, [view], undefined, target);
        ref.render(rs, tc);
        results.push({
          name,
          column,
          actual: [...new Uint8Array(await renderer.readPixels(target))],
          expected: [
            ...(await ref.readRenderTargetPixelsAsync(rt, 0, 0, 2, 1)),
          ],
        });
      }
    }
    return results;
  } finally {
    setShaderDrawHooks(mat, null);
    scene.remove(mesh);
    rs.remove(other);
    rs.environment = null;
    rs.environmentNode = null;
    setEnvironmentLight(scene, null);
    props.dispose();
    for (const resource of [source, mat, oracle, cube, refCube, ...faces])
      resource.dispose();
  }
}
