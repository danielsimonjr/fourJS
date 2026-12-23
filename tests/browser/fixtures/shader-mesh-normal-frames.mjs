import { BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderMeshNormals,
  shaderMeshTangents,
  shaderTransformNormal,
} from "@fourjs/materials";
import {
  Mesh,
  createShaderPropertyUpdates,
  createShaderTransformReader,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-mesh-normal-frames.json" with { type: "json" };

const recorded = recordedPage(recording);

export async function meshNormalFrames(native, out, gpu) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  const scene = new Scene();
  const camera = new OrthographicCamera({ near: 0.1, far: 20 });
  camera.position.set(0.07, -0.04, 2.4);
  camera.rotation.set(...r187("camera rotation"));
  const view = createFullscreenViewport(camera);
  scene.add(camera);
  // Both engines draw the same r187 plane, with authored normals and tangents.
  const geo = new BufferGeometry(r187("geometry")),
    positiveNative = new BufferGeometry(r187("positive tangents"));
  const xyz = [0.23, -0.52, 0.73],
    coat = [-0.47, 0.29, 0.61];
  const matrix = [1.4, 0.12, 0.27, -0.39, 0.81, -0.16, 0.22, 0.34, 1.13];
  const absentNative = new BufferGeometry(r187("no normals"));
  const rows = [];
  try {
    for (const [profile, flat, side, reversed, authored] of [
      ["smooth", false, "front", false, false],
      ["back", false, "back", true, false],
      ["double", false, "double", true, false],
      ["flat", true, "double", true, false],
      ["authored", false, "double", false, true],
      ["missing", false, "front", false, false],
    ]) {
      const geometry =
        profile === "missing" ? absentNative : authored ? positiveNative : geo;
      const bitangentModes =
        profile === "missing"
          ? ["bitangentView"]
          : [
              "bitangentGeometry",
              "bitangentLocal",
              "bitangentView",
              "bitangentWorld",
            ];
      // r187 caches its bitangent helper per material build. Isolate each coordinate space.
      for (const mode of ["base", ...bitangentModes]) {
        const b = new NodeMaterialBuilder();
        const viewPos = b.interpolate(
          b
            .uniform("modelView", "mat4")
            .multiply(b.vec4(b.attribute("position"), 1))
            .swizzle("xyz"),
        );
        const surface = shaderMeshNormals(b, {
          viewPosition: viewPos,
          viewMatrix: b.uniform("cameraView", "mat4"),
          modelViewNormal: b.uniform("normalView", "mat3"),
          side,
          flatShading: flat,
          hasNormals: profile !== "missing",
          ...(authored && {
            surface: b.constant(xyz),
            clearcoat: b.constant(coat),
          }),
        });
        const axes = shaderMeshTangents(b, {
          normals: surface,
          viewPosition: viewPos,
          viewMatrix: b.uniform("cameraView", "mat4"),
          modelView: b.uniform("modelView", "mat4"),
          side,
          flatShading: flat || profile === "missing",
          hasTangents: profile !== "missing",
        });
        const linear = b.matrixFromColumns(
          matrix.slice(0, 3),
          matrix.slice(3, 6),
          matrix.slice(6, 9),
        );
        const cases = [
          ["normalLocal", surface.local],
          ["normalFlat", surface.flat],
          ["normalViewGeometry", surface.viewGeometry],
          ["normalWorldGeometry", surface.worldGeometry],
          ["normalView", surface.view],
          ["normalWorld", surface.world],
          ["clearcoatNormalView", surface.clearcoat],
          ["transformNormalToView", surface.toView(surface.local)],
          ["transformNormal", shaderTransformNormal(b, surface.local)],
          [
            "transformNormalMat3",
            shaderTransformNormal(b, surface.local, linear),
          ],
        ];
        if (profile !== "missing")
          cases.push(["normalGeometry", surface.geometry]);
        cases.push(
          ["tangentView", axes.view],
          ["bitangentView", axes.bitangentView],
        );
        if (profile !== "missing") {
          cases.push(
            [
              "tangentGeometry",
              axes.geometry
                .swizzle("xyz")
                .add(axes.geometry.swizzle("w").multiply(0.2)),
            ],
            ["tangentLocal", axes.local],
            ["tangentWorld", axes.world],
            ["bitangentGeometry", axes.bitangentGeometry],
            ["bitangentLocal", axes.bitangentLocal],
            ["bitangentWorld", axes.bitangentWorld],
          );
        }
        const group = cases.filter(([name]) =>
          mode === "base" ? !name.startsWith("bitangent") : name === mode,
        );
        const selection = b.uniform("selection", "float");
        let output = group[0][1];
        for (let i = 1; i < group.length; i++) {
          output = selection.compare("==", i).choose(group[i][1], output);
        }
        b.output.color = b.vec4(output.multiply(0.27).add(0.46), 1);
        const material = b.build();
        material.side = side;
        const readers = {
          modelView: createShaderTransformReader("modelView"),
          normalView: createShaderTransformReader("normalView"),
          cameraView: ({ view }) => view.camera.viewMatrix,
        };
        const uniforms = Object.fromEntries(
          material.reflection.uniforms
            .filter(({ name }) => name !== "selection")
            .map(({ name }) => [name, readers[name]]),
        );
        setShaderDrawHooks(material, {
          object: createShaderPropertyUpdates({ uniforms }),
        });
        const mesh = new Mesh(geometry, material);
        mesh.rotation.set(...r187("mesh rotation"));
        mesh.scale.set(1.3, 0.84, 0.59);
        scene.add(mesh);
        try {
          resolveWorldTransforms(scene);
          for (let i = 0; i < group.length; i++) {
            if (group.length > 1) material.setUniform("selection", i);
            native.render(scene, [view], undefined, out);
            rows.push({
              profile,
              name: group[i][0],
              actual: [...new Uint8Array(await native.readPixels(out))],
              expected: r187(`${profile} ${group[i][0]}`),
            });
          }
        } finally {
          scene.remove(mesh);
          setShaderDrawHooks(material, null);
          material.dispose();
        }
      }
    }
  } finally {
    geo.dispose();
    absentNative.dispose();
    positiveNative.dispose();
  }
  return rows;
}
