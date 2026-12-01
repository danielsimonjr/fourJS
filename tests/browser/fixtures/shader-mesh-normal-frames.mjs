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
import * as T from "three/webgpu";
import {
  clearcoatNormalView,
  normalFlat,
  tangentGeometry,
  tangentLocal,
  tangentView,
  tangentWorld,
  bitangentGeometry,
  bitangentLocal,
  bitangentView,
  bitangentWorld,
  normalGeometry,
  normalLocal,
  normalView,
  normalViewGeometry,
  normalWorld,
  normalWorldGeometry,
  transformNormal,
  transformNormalToView,
  vec3,
  vec4,
  uniform,
} from "three/tsl";

export async function meshNormalFrames(native, ref, out, target) {
  const scene = new Scene(),
    rs = new T.Scene();
  const camera = new OrthographicCamera({ near: 0.1, far: 20 }),
    tc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  camera.position.set(0.07, -0.04, 2.4);
  tc.position.set(0.07, -0.04, 2.4);
  tc.rotation.set(-0.07, 0.09, 0.13);
  camera.rotation.set(...tc.quaternion.toArray());
  const view = createFullscreenViewport(camera);
  scene.add(camera);
  rs.add(tc);
  const tg = new T.PlaneGeometry(4, 4);
  const normals = tg.getAttribute("normal");
  for (let i = 0; i < normals.count; i++) {
    const n = new T.Vector3(0.16 + 0.12 * i, 0.48 - 0.18 * i, 1).normalize();
    normals.setXYZ(i, n.x, n.y, n.z);
  }
  const tangents = [];
  for (let i = 0; i < normals.count; i++) {
    const v = new T.Vector3(0.82, 0.23 + 0.04 * i, -0.3 - 0.06 * i).normalize();
    tangents.push(v.x, v.y, v.z, -1);
  }
  tg.setAttribute("tangent", new T.Float32BufferAttribute(tangents, 4));
  const positive = tg.clone();
  const pt = positive.getAttribute("tangent");
  for (let i = 0; i < pt.count; i++) pt.setW(i, 1);
  const nativeGeometry = (geometry) =>
    new BufferGeometry({
      positions: geometry.getAttribute("position").array,
      indices: geometry.index.array,
      normals: geometry.getAttribute("normal")?.array,
      tangents: geometry.getAttribute("tangent")?.array,
      uvs: geometry.getAttribute("uv").array,
    });
  const geo = nativeGeometry(tg),
    positiveNative = nativeGeometry(positive);
  const xyz = [0.23, -0.52, 0.73],
    coat = [-0.47, 0.29, 0.61];
  const matrix = [1.4, 0.12, 0.27, -0.39, 0.81, -0.16, 0.22, 0.34, 1.13];
  const absent = tg.clone();
  absent.deleteAttribute("normal");
  absent.deleteAttribute("tangent");
  const absentNative = nativeGeometry(absent);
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
      const oracleGeometry =
        profile === "missing" ? absent : authored ? positive : tg;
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
        const b = new NodeMaterialBuilder(),
          rm = new T.MeshPhysicalNodeMaterial();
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
          ["normalLocal", surface.local, normalLocal],
          ["normalFlat", surface.flat, normalFlat],
          ["normalViewGeometry", surface.viewGeometry, normalViewGeometry],
          ["normalWorldGeometry", surface.worldGeometry, normalWorldGeometry],
          ["normalView", surface.view, normalView],
          ["normalWorld", surface.world, normalWorld],
          ["clearcoatNormalView", surface.clearcoat, clearcoatNormalView],
          [
            "transformNormalToView",
            surface.toView(surface.local),
            transformNormalToView(normalLocal),
          ],
          [
            "transformNormal",
            shaderTransformNormal(b, surface.local),
            transformNormal(normalLocal),
          ],
          [
            "transformNormalMat3",
            shaderTransformNormal(b, surface.local, linear),
            transformNormal(
              normalLocal,
              uniform(new T.Matrix3().fromArray(matrix)),
            ),
          ],
        ];
        if (profile !== "missing")
          cases.push(["normalGeometry", surface.geometry, normalGeometry]);
        cases.push(
          ["tangentView", axes.view, tangentView],
          ["bitangentView", axes.bitangentView, bitangentView],
        );
        if (profile !== "missing") {
          cases.push(
            [
              "tangentGeometry",
              axes.geometry
                .swizzle("xyz")
                .add(axes.geometry.swizzle("w").multiply(0.2)),
              tangentGeometry.xyz.add(tangentGeometry.w.mul(0.2)),
            ],
            ["tangentLocal", axes.local, tangentLocal],
            ["tangentWorld", axes.world, tangentWorld],
            ["bitangentGeometry", axes.bitangentGeometry, bitangentGeometry],
            ["bitangentLocal", axes.bitangentLocal, bitangentLocal],
            ["bitangentWorld", axes.bitangentWorld, bitangentWorld],
          );
        }
        const group = cases.filter(([name]) =>
          mode === "base" ? !name.startsWith("bitangent") : name === mode,
        );
        const selection = b.uniform("selection", "float"),
          refSelection = uniform(0);
        let output = group[0][1],
          refOutput = group[0][2];
        for (let i = 1; i < group.length; i++) {
          output = selection.compare("==", i).choose(group[i][1], output);
          refOutput = refSelection.equal(i).select(group[i][2], refOutput);
        }
        b.output.color = b.vec4(output.multiply(0.27).add(0.46), 1);
        const material = b.build();
        rm.side = {
          front: T.FrontSide,
          back: T.BackSide,
          double: T.DoubleSide,
        }[side];
        material.side = side;
        rm.flatShading = flat;
        rm.fragmentNode = vec4(refOutput.mul(0.27).add(0.46), 1);
        if (authored) {
          rm.normalNode = vec3(...xyz);
          rm.clearcoatNormalNode = vec3(...coat);
        }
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
        const mesh = new Mesh(geometry, material),
          tm = new T.Mesh(oracleGeometry, rm);
        tm.rotation.set(0.23, reversed ? Math.PI + 0.12 : -0.21, -0.04);
        mesh.rotation.set(...tm.quaternion.toArray());
        mesh.scale.set(1.3, 0.84, 0.59);
        tm.scale.set(1.3, 0.84, 0.59);
        scene.add(mesh);
        rs.add(tm);
        try {
          resolveWorldTransforms(scene);
          for (let i = 0; i < group.length; i++) {
            if (group.length > 1) material.setUniform("selection", i);
            refSelection.value = i;
            native.render(scene, [view], undefined, out);
            ref.render(rs, tc);
            rows.push({
              profile,
              name: group[i][0],
              actual: [...new Uint8Array(await native.readPixels(out))],
              expected: [
                ...(await ref.readRenderTargetPixelsAsync(target, 0, 0, 2, 1)),
              ],
            });
          }
        } finally {
          scene.remove(mesh);
          rs.remove(tm);
          setShaderDrawHooks(material, null);
          material.dispose();
          rm.dispose();
        }
      }
    }
  } finally {
    geo.dispose();
    tg.dispose();
    absent.dispose();
    absentNative.dispose();
    positive.dispose();
    positiveNative.dispose();
  }
  return rows;
}
